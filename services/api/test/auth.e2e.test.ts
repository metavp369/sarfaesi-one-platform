import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AuthResponse, OtpChallengeResponse } from '@sarfaesi/shared-types';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { ENV } from '../src/config/config.module.js';
import type { Env } from '../src/config/env.js';
import { setupTestDatabase } from './setup-db.js';

let app: INestApplication;
let db: Awaited<ReturnType<typeof setupTestDatabase>>;
let http: ReturnType<typeof request>;

const BORROWER_MOBILE = '+919812300001';

beforeAll(async () => {
  db = await setupTestDatabase();
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: db.appUrl,
    JWT_ACCESS_SECRET: 'test-access-secret-0123456789abcdefghijklmnop',
    OTP_HMAC_SECRET: 'test-otp-secret-0123456789abcdefghijklmnopqrs',
    FIELD_ENCRYPTION_KEYS: `t1:${Buffer.alloc(32, 9).toString('base64')}`,
    FIELD_ENCRYPTION_ACTIVE_KEY_ID: 't1',
    OTP_DEV_ECHO: 'true',
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  configureApp(app, app.get<Env>(ENV));
  await app.init();
  http = request(app.getHttpServer());
});

afterAll(async () => {
  await app?.close();
  await db?.drop();
});

async function signUpBorrower(): Promise<AuthResponse> {
  const challenge = await http
    .post('/api/v1/auth/register')
    .set('x-client-platform', 'android')
    .send({
      fullName: 'Asha Patil',
      mobile: '98123 00001',
      role: 'borrower',
      state: 'Maharashtra',
      city: 'Pune',
      preferredLanguage: 'mr',
      consents: ['account', 'ai_document_analysis'],
      privacyNoticeVersion: '2026-12',
    })
    .expect(202);
  const body = challenge.body as OtpChallengeResponse;
  expect(body.devCode).toMatch(/^\d{6}$/);
  const verified = await http
    .post('/api/v1/auth/verify-otp')
    .send({ challengeId: body.challengeId, code: body.devCode, deviceName: 'Pixel 9' })
    .expect(200);
  return verified.body as AuthResponse;
}

describe('health', () => {
  it('reports the database as up', async () => {
    const res = await http.get('/api/v1/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', checks: { database: 'up' } });
    expect(res.headers['x-request-id']).toBeTruthy();
  });
});

describe('registration and login', () => {
  let session: AuthResponse;

  it('registers a borrower end to end, as a least-privilege database user', async () => {
    session = await signUpBorrower();
    expect(session.user).toMatchObject({
      mobile: BORROWER_MOBILE,
      roles: ['borrower'],
      preferredLanguage: 'mr',
      status: 'active',
    });
    expect(session.tokens.tokenType).toBe('Bearer');

    const { rows: profile } = await db.owner.query(
      `SELECT city FROM borrower.profiles WHERE user_id = $1`,
      [session.user.id],
    );
    expect(profile).toEqual([{ city: 'Pune' }]);
    const { rows: consents } = await db.owner.query(
      `SELECT purpose, channel FROM identity.consents WHERE user_id = $1 ORDER BY purpose`,
      [session.user.id],
    );
    expect(consents).toEqual([
      { purpose: 'account', channel: 'android' },
      { purpose: 'ai_document_analysis', channel: 'android' },
    ]);
    const { rows: events } = await db.owner.query(
      `SELECT event_type, payload FROM platform.outbox_events WHERE aggregate_id = $1`,
      [session.user.id],
    );
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0].payload)).not.toContain('Asha');
    const { rows: audit } = await db.owner.query(
      `SELECT action FROM audit.events WHERE actor_user_id = $1 ORDER BY occurred_at`,
      [session.user.id],
    );
    expect(audit.map((a) => a.action)).toEqual(['auth.register', 'auth.login']);
  });

  it('returns the current user for a valid token and 401 without one', async () => {
    const me = await http
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${session.tokens.accessToken}`)
      .expect(200);
    expect(me.body.id).toBe(session.user.id);
    const anon = await http.get('/api/v1/auth/me').expect(401);
    expect(anon.body).toMatchObject({ statusCode: 401, error: 'UNAUTHORIZED' });
  });

  it('rotates refresh tokens and revokes the family when an old one is replayed', async () => {
    const first = session.tokens.refreshToken;
    const rotated = await http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: first })
      .expect(200);
    expect(rotated.body.refreshToken).not.toBe(first);

    await http.post('/api/v1/auth/refresh').send({ refreshToken: first }).expect(401);
    // The legitimately rotated token is now dead too: theft detection.
    await http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: rotated.body.refreshToken })
      .expect(401);
    const { rows } = await db.owner.query(
      `SELECT count(*)::int AS n FROM audit.events WHERE action = 'auth.refresh_reuse_detected'`,
    );
    expect(rows[0].n).toBe(1);
  });

  it('signs an existing user in, and logout ends the session', async () => {
    const login = await http
      .post('/api/v1/auth/login')
      .send({ mobile: BORROWER_MOBILE })
      .expect(202);
    const auth = await http
      .post('/api/v1/auth/verify-otp')
      .send({ challengeId: login.body.challengeId, code: login.body.devCode })
      .expect(200);
    await http
      .post('/api/v1/auth/logout')
      .send({ refreshToken: auth.body.tokens.refreshToken })
      .expect(204);
    await http
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: auth.body.tokens.refreshToken })
      .expect(401);
  });

  it('answers sign-up for an existing number with a login code, not an error', async () => {
    const res = await http
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Someone Else',
        mobile: BORROWER_MOBILE,
        role: 'buyer',
        consents: ['account'],
        privacyNoticeVersion: '2026-12',
      })
      .expect(202);
    const verified = await http
      .post('/api/v1/auth/verify-otp')
      .send({ challengeId: res.body.challengeId, code: res.body.devCode })
      .expect(200);
    // Still the original borrower account; sign-up did not create or change anything.
    expect(verified.body.user).toMatchObject({ fullName: 'Asha Patil', roles: ['borrower'] });
  });

  it('does not reveal whether an unknown number is registered', async () => {
    const res = await http.post('/api/v1/auth/login').send({ mobile: '9000011111' }).expect(202);
    expect(res.body.challengeId).toBeTruthy();
    expect(res.body.devCode).toBeUndefined();
  });

  it('refuses privileged roles at sign-up', async () => {
    const res = await http
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Mallory',
        mobile: '9000022222',
        role: 'admin',
        consents: ['account'],
        privacyNoticeVersion: '2026-12',
      })
      .expect(400);
    expect(res.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'role' })]),
    );
  });
});

describe('OTP abuse controls', () => {
  it('locks a challenge after five wrong codes', async () => {
    const login = await http
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Ravi Shah',
        mobile: '9000033333',
        role: 'buyer',
        consents: ['account'],
        privacyNoticeVersion: '2026-12',
      })
      .expect(202);
    const wrong = login.body.devCode === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      await http
        .post('/api/v1/auth/verify-otp')
        .send({ challengeId: login.body.challengeId, code: wrong })
        .expect(401);
    }
    await http
      .post('/api/v1/auth/verify-otp')
      .send({ challengeId: login.body.challengeId, code: login.body.devCode })
      .expect(429);
  });

  it('limits how many codes one number can request', async () => {
    // BORROWER_MOBILE has used its 3 codes in this window (two logins above plus the sign-up redirect).
    const res = await http.post('/api/v1/auth/login').send({ mobile: BORROWER_MOBILE }).expect(429);
    expect(res.body.message).toMatch(/Too many codes/);
  });
});
