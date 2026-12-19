import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { CurrentUser, TokenPair } from '@sarfaesi/shared-types';
import type { AccessTokenClaims } from '../../common/auth-context.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import type { Tx } from '../../infrastructure/database/database.service.js';

export interface SessionMeta {
  deviceName?: string | undefined;
  userAgent?: string | null | undefined;
  ip?: string | null | undefined;
}

export interface SessionRow {
  id: string;
  user_id: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_reason: string | null;
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Access tokens: short-lived HS256 JWTs carrying roles.
 * Refresh tokens: opaque random strings, stored hashed, rotated on every use.
 * Reuse of a rotated token revokes the whole family (theft detection).
 */
@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async issue(
    tx: Tx,
    user: CurrentUser,
    meta: SessionMeta,
    family?: { familyId: string; parentId: string },
  ): Promise<TokenPair> {
    const familyId = family?.familyId ?? randomUUID();
    const refreshToken = randomBytes(48).toString('base64url');
    const now = Date.now();
    const refreshExpires = new Date(now + this.env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    const accessExpires = new Date(now + this.env.JWT_ACCESS_TTL_SECONDS * 1000);

    await tx.query(
      `INSERT INTO identity.sessions (user_id, family_id, token_hash, parent_id, device_name, user_agent, ip, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        user.id,
        familyId,
        hashToken(refreshToken),
        family?.parentId ?? null,
        meta.deviceName ?? null,
        meta.userAgent ?? null,
        meta.ip ?? null,
        refreshExpires,
      ],
    );

    const claims: AccessTokenClaims = {
      sub: user.id,
      roles: user.roles,
      org: user.organisationId,
      sid: familyId,
    };
    const accessToken = await this.jwt.signAsync(claims, {
      expiresIn: this.env.JWT_ACCESS_TTL_SECONDS,
      issuer: this.env.JWT_ISSUER,
    });

    return {
      accessToken,
      accessTokenExpiresAt: accessExpires.toISOString(),
      refreshToken,
      refreshTokenExpiresAt: refreshExpires.toISOString(),
      tokenType: 'Bearer',
    };
  }

  async findSession(tx: Tx, refreshToken: string): Promise<SessionRow | null> {
    const { rows } = await tx.query<SessionRow>(
      `SELECT id, user_id, family_id, expires_at, revoked_at, revoked_reason
         FROM identity.sessions WHERE token_hash = $1 FOR UPDATE`,
      [hashToken(refreshToken)],
    );
    return rows[0] ?? null;
  }

  async revoke(tx: Tx, sessionId: string, reason: string): Promise<void> {
    await tx.query(
      `UPDATE identity.sessions SET revoked_at = now(), revoked_reason = $2, last_used_at = now() WHERE id = $1 AND revoked_at IS NULL`,
      [sessionId, reason],
    );
  }

  async revokeFamily(tx: Tx, familyId: string, reason: string): Promise<void> {
    await tx.query(
      `UPDATE identity.sessions SET revoked_at = now(), revoked_reason = $2 WHERE family_id = $1 AND revoked_at IS NULL`,
      [familyId, reason],
    );
  }

  verifyAccessToken(token: string): Promise<AccessTokenClaims> {
    return this.jwt.verifyAsync<AccessTokenClaims>(token, { issuer: this.env.JWT_ISSUER });
  }
}
