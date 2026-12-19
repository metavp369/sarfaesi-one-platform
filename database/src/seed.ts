import pg from 'pg';

/**
 * Development seed. Synthetic data only: production borrower data must never
 * be copied into development or test (ARCH §15.4).
 */
export async function seed(connectionString: string, log: (l: string) => void = () => undefined) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('BEGIN');
    const institutions: Array<[string, string, string, string[]]> = [
      ['State Bank of India', 'SBI', 'bank', ['SBI', 'State Bank of India']],
      ['Bank of Baroda', 'BoB', 'bank', ['BOB', 'Bank of Baroda']],
      ['Canara Bank', 'Canara', 'bank', ['Canara Bank']],
      ['Union Bank of India', 'UBI', 'bank', ['Union Bank', 'Union Bank of India']],
    ];
    for (const [name, short, type, aliases] of institutions) {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO organisations.institutions (name, short_name, type) VALUES ($1, $2, $3)
         ON CONFLICT (lower(name)) DO UPDATE SET short_name = EXCLUDED.short_name RETURNING id`,
        [name, short, type],
      );
      for (const alias of aliases) {
        await client.query(
          `INSERT INTO organisations.institution_aliases (institution_id, alias) VALUES ($1, $2)
           ON CONFLICT (lower(alias)) DO NOTHING`,
          [rows[0]!.id, alias],
        );
      }
    }

    // A super admin for local development, signing in with OTP on this number.
    const { rows: admin } = await client.query<{ id: string }>(
      `INSERT INTO identity.users (full_name, mobile, status, mobile_verified_at)
       VALUES ('Local Admin', '+919000000001', 'active', now())
       ON CONFLICT (mobile) WHERE deleted_at IS NULL DO UPDATE SET full_name = EXCLUDED.full_name
       RETURNING id`,
    );
    await client.query(
      `INSERT INTO identity.user_roles (user_id, role_id)
       SELECT $1, id FROM identity.roles WHERE name IN ('admin', 'super_admin')
       ON CONFLICT DO NOTHING`,
      [admin[0]!.id],
    );
    await client.query('COMMIT');
    log('seeded institutions and local admin (+919000000001)');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}
