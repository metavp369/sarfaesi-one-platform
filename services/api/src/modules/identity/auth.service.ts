import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  AuthResponse,
  CurrentUser,
  OtpChallengeResponse,
  OtpPurpose,
  TokenPair,
} from '@sarfaesi/shared-types';
import type { LoginInput, RegisterInput, VerifyOtpInput } from '@sarfaesi/validation';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { DatabaseService, type Tx } from '../../infrastructure/database/database.service.js';
import { OutboxService } from '../../infrastructure/outbox/outbox.service.js';
import { SMS, type SmsPort } from '../../infrastructure/sms/sms.port.js';
import { AuditService } from '../audit/audit.service.js';
import { UsersRepository } from '../users/users.repository.js';
import { generateOtp, hashOtp, otpMatches } from './otp.js';
import { TokenService, type SessionMeta } from './token.service.js';

export interface ClientMeta extends SessionMeta {
  requestId?: string | undefined;
  channel: 'web' | 'android' | 'ios';
}

const INVALID_CODE = 'Invalid or expired code';

/** Sign-up details held on the OTP challenge until the number is verified. */
type PendingRegistration = RegisterInput & { channel: ClientMeta['channel'] };

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DatabaseService,
    private readonly users: UsersRepository,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @Inject(SMS) private readonly sms: SmsPort,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Starts sign-up. If the number is already registered we quietly send a
   * login OTP instead, so the endpoint does not reveal who has an account.
   */
  register(input: RegisterInput, meta: ClientMeta): Promise<OtpChallengeResponse> {
    return this.startChallenge(input.mobile, meta, async (tx) => {
      const existing = await this.users.findByMobile(tx, input.mobile);
      // Consent is recorded with the channel it was given on, not the one used to verify.
      return existing
        ? { purpose: 'login', send: true }
        : { purpose: 'register', send: true, pending: { ...input, channel: meta.channel } };
    });
  }

  /** Starts login. Unknown numbers get an identical response but no SMS. */
  login(input: LoginInput, meta: ClientMeta): Promise<OtpChallengeResponse> {
    return this.startChallenge(input.mobile, meta, async (tx) => {
      const existing = await this.users.findByMobile(tx, input.mobile);
      return { purpose: 'login', send: !!existing && existing.status === 'active' };
    });
  }

  async verifyOtp(input: VerifyOtpInput, meta: ClientMeta): Promise<AuthResponse> {
    // Failed attempts must be counted even though the request fails, so the
    // transaction returns an outcome and errors are thrown after commit.
    const outcome = await this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        mobile: string;
        purpose: OtpPurpose;
        code_hash: string;
        pending_registration: PendingRegistration | null;
        attempts: number;
        max_attempts: number;
        expired: boolean;
        consumed: boolean;
      }>(
        `SELECT id, mobile, purpose, code_hash, pending_registration, attempts, max_attempts,
                expires_at < now() AS expired, consumed_at IS NOT NULL AS consumed
           FROM identity.otp_challenges WHERE id = $1 FOR UPDATE`,
        [input.challengeId],
      );
      const ch = rows[0];
      if (!ch || ch.expired || ch.consumed) return { error: 'invalid' as const };
      if (ch.attempts >= ch.max_attempts) return { error: 'locked' as const };

      await tx.query(`UPDATE identity.otp_challenges SET attempts = attempts + 1 WHERE id = $1`, [
        ch.id,
      ]);
      if (!otpMatches(this.env.OTP_HMAC_SECRET, ch.id, input.code, ch.code_hash)) {
        await this.audit.record(
          {
            action: 'auth.otp_failed',
            outcome: 'failure',
            requestId: meta.requestId,
            ip: meta.ip,
            metadata: { challengeId: ch.id },
          },
          tx,
        );
        return { error: 'invalid' as const };
      }
      await tx.query(
        `UPDATE identity.otp_challenges SET consumed_at = now(), pending_registration = NULL WHERE id = $1`,
        [ch.id],
      );

      let user = await this.users.findByMobile(tx, ch.mobile);
      if (!user && ch.purpose === 'register' && ch.pending_registration) {
        user = await this.createAccount(tx, ch.pending_registration, meta);
      }
      if (!user) return { error: 'invalid' as const };
      if (user.status !== 'active') return { error: 'suspended' as const };

      await this.users.touchLogin(tx, user.id);
      const tokens = await this.tokens.issue(tx, user, meta);
      await this.audit.record(
        {
          action: 'auth.login',
          actorUserId: user.id,
          actorRoles: user.roles,
          requestId: meta.requestId,
          ip: meta.ip,
          userAgent: meta.userAgent,
          metadata: { channel: meta.channel },
        },
        tx,
      );
      return { user, tokens };
    });

    if ('error' in outcome) {
      if (outcome.error === 'locked')
        throw new HttpException(
          'Too many attempts. Request a new code.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      if (outcome.error === 'suspended') throw new ForbiddenException('This account is not active');
      throw new UnauthorizedException(INVALID_CODE);
    }
    return outcome;
  }

  async refresh(refreshToken: string, meta: ClientMeta): Promise<TokenPair> {
    const outcome = await this.db.transaction(async (tx) => {
      const session = await this.tokens.findSession(tx, refreshToken);
      if (!session) return { error: true as const };
      if (session.revoked_at) {
        if (session.revoked_reason === 'rotated') {
          // A rotated token came back: assume theft and end every session in the family.
          await this.tokens.revokeFamily(tx, session.family_id, 'reuse_detected');
          await this.audit.record(
            {
              action: 'auth.refresh_reuse_detected',
              actorUserId: session.user_id,
              outcome: 'denied',
              requestId: meta.requestId,
              ip: meta.ip,
              metadata: { familyId: session.family_id },
            },
            tx,
          );
        }
        return { error: true as const };
      }
      if (session.expires_at.getTime() < Date.now()) return { error: true as const };

      const user = await this.users.findById(tx, session.user_id);
      if (!user || user.status !== 'active') {
        await this.tokens.revokeFamily(tx, session.family_id, 'user_inactive');
        return { error: true as const };
      }
      await this.tokens.revoke(tx, session.id, 'rotated');
      return {
        tokens: await this.tokens.issue(tx, user, meta, {
          familyId: session.family_id,
          parentId: session.id,
        }),
      };
    });
    if ('error' in outcome)
      throw new UnauthorizedException('Session expired. Please sign in again.');
    return outcome.tokens;
  }

  async logout(refreshToken: string, meta: ClientMeta): Promise<void> {
    await this.db.transaction(async (tx) => {
      const session = await this.tokens.findSession(tx, refreshToken);
      if (!session) return;
      await this.tokens.revokeFamily(tx, session.family_id, 'logout');
      await this.audit.record(
        {
          action: 'auth.logout',
          actorUserId: session.user_id,
          requestId: meta.requestId,
          ip: meta.ip,
        },
        tx,
      );
    });
  }

  async me(userId: string): Promise<CurrentUser> {
    const user = await this.db.transaction((tx) => this.users.findById(tx, userId), { userId });
    if (!user) throw new UnauthorizedException();
    return user;
  }

  private async startChallenge(
    mobile: string,
    meta: ClientMeta,
    decide: (
      tx: Tx,
    ) => Promise<{ purpose: OtpPurpose; send: boolean; pending?: PendingRegistration }>,
  ): Promise<OtpChallengeResponse> {
    const code = generateOtp();
    const result = await this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM identity.otp_challenges
          WHERE mobile = $1 AND created_at > now() - make_interval(mins => $2)`,
        [mobile, this.env.OTP_WINDOW_MINUTES],
      );
      if (rows[0]!.n >= this.env.OTP_MAX_PER_WINDOW) return { limited: true as const };

      const decision = await decide(tx);
      const { rows: created } = await tx.query<{ id: string; expires_at: Date }>(
        `INSERT INTO identity.otp_challenges (id, mobile, purpose, code_hash, pending_registration, expires_at, request_ip)
         VALUES (gen_random_uuid(), $1, $2, '', $3, now() + make_interval(secs => $4), $5)
         RETURNING id, expires_at`,
        [
          mobile,
          decision.purpose,
          decision.pending ? JSON.stringify(decision.pending) : null,
          this.env.OTP_TTL_SECONDS,
          meta.ip ?? null,
        ],
      );
      const challenge = created[0]!;
      await tx.query(`UPDATE identity.otp_challenges SET code_hash = $2 WHERE id = $1`, [
        challenge.id,
        hashOtp(this.env.OTP_HMAC_SECRET, challenge.id, code),
      ]);
      return { limited: false as const, challenge, send: decision.send };
    });

    if (result.limited) {
      throw new HttpException(
        'Too many codes requested. Try again in a few minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (result.send)
      await this.sms.sendOtp(mobile, code, Math.round(this.env.OTP_TTL_SECONDS / 60));

    return {
      challengeId: result.challenge.id,
      expiresAt: result.challenge.expires_at.toISOString(),
      ...(this.env.OTP_DEV_ECHO && result.send ? { devCode: code } : {}),
    };
  }

  private async createAccount(
    tx: Tx,
    reg: PendingRegistration,
    meta: ClientMeta,
  ): Promise<CurrentUser> {
    const userId = await this.users.create(tx, reg);
    await this.users.recordConsents(
      tx,
      userId,
      reg.consents,
      reg.privacyNoticeVersion,
      reg.channel,
      meta.ip ?? null,
    );
    if (reg.role === 'borrower') {
      await tx.asBorrower(userId, (b) =>
        b.query(
          `INSERT INTO borrower.profiles (user_id, state, city, preferred_language) VALUES ($1, $2, $3, $4)`,
          [userId, reg.state ?? null, reg.city ?? null, reg.preferredLanguage],
        ),
      );
    }
    await this.outbox.enqueue(tx, {
      type: 'USER_REGISTERED',
      aggregateType: 'user',
      aggregateId: userId,
      // No PII in events: consumers look the user up if they are allowed to.
      payload: { role: reg.role, preferredLanguage: reg.preferredLanguage, channel: reg.channel },
    });
    await this.audit.record(
      {
        action: 'auth.register',
        actorUserId: userId,
        actorRoles: [reg.role],
        entityType: 'user',
        entityId: userId,
        requestId: meta.requestId,
        ip: meta.ip,
        metadata: { consents: reg.consents, noticeVersion: reg.privacyNoticeVersion },
      },
      tx,
    );
    const user = await this.users.findById(tx, userId);
    return user!;
  }
}
