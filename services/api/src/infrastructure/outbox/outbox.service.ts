import { Injectable } from '@nestjs/common';
import type { EventType } from '@sarfaesi/shared-types';
import type { Tx } from '../database/database.service.js';

/**
 * Transactional outbox (ARCH §11). Call inside the same transaction as the
 * state change; a relay worker publishes rows to the queue and marks them sent.
 */
@Injectable()
export class OutboxService {
  async enqueue(
    tx: Tx,
    event: {
      type: EventType;
      aggregateType: string;
      aggregateId: string;
      payload?: Record<string, unknown>;
      version?: number;
    },
  ): Promise<string> {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO platform.outbox_events (event_type, event_version, aggregate_type, aggregate_id, payload)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [
        event.type,
        event.version ?? 1,
        event.aggregateType,
        event.aggregateId,
        JSON.stringify(event.payload ?? {}),
      ],
    );
    return rows[0]!.id;
  }
}
