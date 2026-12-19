import type { DomainEvent } from '@sarfaesi/shared-types';

/** Message queue abstraction (ADR-012: SQS). Business code depends only on this. */
export interface QueuePort {
  publish(
    event: DomainEvent,
    options?: { deduplicationId?: string; delaySeconds?: number },
  ): Promise<void>;
  /** Registers a consumer. Local driver only; SQS consumers run as separate workers. */
  subscribe?(handler: (event: DomainEvent) => Promise<void>): void;
}

export const QUEUE = Symbol('QUEUE');
