import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';

export interface RequestContext {
  userId?: string | null;
  tenantId?: string | null;
}

/** A transaction-bound client. Queries run as so_app unless inside asBorrower. */
export interface Tx {
  query<R extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    values?: unknown[],
  ): Promise<pg.QueryResult<R>>;
  /**
   * Runs fn with the borrower-domain role and the given borrower as the RLS
   * subject, then returns to so_app. This is the only way into the borrower schema.
   */
  asBorrower<T>(borrowerUserId: string, fn: (tx: Tx) => Promise<T>): Promise<T>;
}

/**
 * Owns the connection pool. Every unit of work runs in a transaction that
 * first drops to a least-privilege group role (so_app), so even a
 * misconfigured superuser login cannot reach borrower data by accident.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  readonly pool: pg.Pool;

  constructor(@Inject(ENV) env: Env) {
    this.pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX });
    this.pool.on('error', (err) => this.logger.error(`Idle client error: ${err.message}`));
  }

  async transaction<T>(fn: (tx: Tx) => Promise<T>, ctx: RequestContext = {}): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await this.enter(client, 'so_app', ctx);
      const tx = this.wrap(client, ctx);
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  private async enter(client: pg.PoolClient, role: 'so_app' | 'so_borrower', ctx: RequestContext) {
    await client.query(`SET LOCAL ROLE ${role}`);
    await client.query(
      `SELECT set_config('app.user_id', $1, true), set_config('app.tenant_id', $2, true)`,
      [ctx.userId ?? '', ctx.tenantId ?? ''],
    );
  }

  private wrap(client: pg.PoolClient, ctx: RequestContext): Tx {
    const tx: Tx = {
      query: (text, values) => client.query(text, values as unknown[]),
      asBorrower: async (borrowerUserId, fn) => {
        await this.enter(client, 'so_borrower', { ...ctx, userId: borrowerUserId });
        try {
          return await fn(tx);
        } finally {
          await this.enter(client, 'so_app', ctx);
        }
      },
    };
    return tx;
  }
}
