import { Injectable } from '@nestjs/common';
import type { ConsentPurpose, CurrentUser, Locale, Role, UserStatus } from '@sarfaesi/shared-types';
import type { Tx } from '../../infrastructure/database/database.service.js';

interface UserRow {
  id: string;
  full_name: string;
  mobile: string;
  email: string | null;
  status: UserStatus;
  preferred_language: Locale;
  roles: Role[];
  organisation_id: string | null;
}

const SELECT_USER = `
  SELECT u.id, u.full_name, u.mobile, u.email, u.status, u.preferred_language,
         coalesce(array_agg(r.name ORDER BY r.name) FILTER (WHERE r.name IS NOT NULL), '{}') AS roles,
         m.organisation_id
    FROM identity.users u
    LEFT JOIN identity.user_roles ur ON ur.user_id = u.id
    LEFT JOIN identity.roles r ON r.id = ur.role_id
    LEFT JOIN organisations.members m ON m.user_id = u.id
   WHERE u.deleted_at IS NULL AND %WHERE%
   GROUP BY u.id, m.organisation_id`;

function toCurrentUser(r: UserRow): CurrentUser {
  return {
    id: r.id,
    fullName: r.full_name,
    mobile: r.mobile,
    email: r.email,
    status: r.status,
    preferredLanguage: r.preferred_language,
    roles: r.roles,
    organisationId: r.organisation_id,
  };
}

@Injectable()
export class UsersRepository {
  async findById(tx: Tx, id: string): Promise<CurrentUser | null> {
    const { rows } = await tx.query<UserRow>(SELECT_USER.replace('%WHERE%', 'u.id = $1'), [id]);
    return rows[0] ? toCurrentUser(rows[0]) : null;
  }

  async findByMobile(tx: Tx, mobile: string): Promise<CurrentUser | null> {
    const { rows } = await tx.query<UserRow>(SELECT_USER.replace('%WHERE%', 'u.mobile = $1'), [
      mobile,
    ]);
    return rows[0] ? toCurrentUser(rows[0]) : null;
  }

  async create(
    tx: Tx,
    input: {
      fullName: string;
      mobile: string;
      email?: string | undefined;
      state?: string | undefined;
      city?: string | undefined;
      preferredLanguage: Locale;
      role: Role;
    },
  ): Promise<string> {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO identity.users (full_name, mobile, email, state, city, preferred_language, status, mobile_verified_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'active', now()) RETURNING id`,
      [
        input.fullName,
        input.mobile,
        input.email ?? null,
        input.state ?? null,
        input.city ?? null,
        input.preferredLanguage,
      ],
    );
    const id = rows[0]!.id;
    await tx.query(
      `INSERT INTO identity.user_roles (user_id, role_id) SELECT $1, id FROM identity.roles WHERE name = $2`,
      [id, input.role],
    );
    return id;
  }

  async recordConsents(
    tx: Tx,
    userId: string,
    purposes: ConsentPurpose[],
    noticeVersion: string,
    channel: string,
    ip: string | null,
  ): Promise<void> {
    for (const purpose of purposes) {
      await tx.query(
        `INSERT INTO identity.consents (user_id, purpose, notice_version, channel, ip)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, purpose) WHERE withdrawn_at IS NULL DO NOTHING`,
        [userId, purpose, noticeVersion, channel, ip],
      );
    }
  }

  async touchLogin(tx: Tx, userId: string): Promise<void> {
    await tx.query(`UPDATE identity.users SET last_login_at = now() WHERE id = $1`, [userId]);
  }
}
