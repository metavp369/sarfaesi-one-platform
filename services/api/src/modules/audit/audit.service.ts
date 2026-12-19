import { Injectable } from '@nestjs/common';
import { DatabaseService, type Tx } from '../../infrastructure/database/database.service.js';

export interface AuditEntry {
  action: string;
  actorUserId?: string | null;
  actorRoles?: string[];
  entityType?: string;
  entityId?: string | null;
  outcome?: 'success' | 'denied' | 'failure';
  purpose?: string;
  requestId?: string;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

/** Writes to the append-only audit.events table (ARCH §19, scenario 9). */
@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  /** Pass tx to make the audit record commit or roll back with the action itself. */
  async record(entry: AuditEntry, tx?: Tx): Promise<void> {
    const run = (t: Tx) =>
      t.query(
        `INSERT INTO audit.events (action, actor_user_id, actor_roles, entity_type, entity_id, outcome, purpose, request_id, ip, user_agent, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          entry.action,
          entry.actorUserId ?? null,
          entry.actorRoles ?? [],
          entry.entityType ?? null,
          entry.entityId ?? null,
          entry.outcome ?? 'success',
          entry.purpose ?? null,
          entry.requestId ?? null,
          entry.ip ?? null,
          entry.userAgent ?? null,
          JSON.stringify(entry.metadata ?? {}),
        ],
      );
    if (tx) await run(tx);
    else await this.db.transaction(run);
  }
}
