import { Logger } from '@nestjs/common';
import type { DomainEvent } from '@sarfaesi/shared-types';
import type { QueuePort } from './queue.port.js';

/**
 * In-process queue for development and tests. Delivers asynchronously, retries
 * a failing handler three times, then parks the event in a dead-letter list,
 * so local behaviour matches what SQS + a DLQ will do in AWS.
 */
export class LocalQueueAdapter implements QueuePort {
  private readonly logger = new Logger(LocalQueueAdapter.name);
  private readonly handlers: Array<(e: DomainEvent) => Promise<void>> = [];
  private readonly seen = new Set<string>();
  readonly deadLetters: DomainEvent[] = [];
  readonly published: DomainEvent[] = [];

  async publish(event: DomainEvent, options: { deduplicationId?: string } = {}): Promise<void> {
    const dedupe = options.deduplicationId ?? event.id;
    if (this.seen.has(dedupe)) return;
    this.seen.add(dedupe);
    this.published.push(event);
    queueMicrotask(() => void this.deliver(event));
  }

  subscribe(handler: (event: DomainEvent) => Promise<void>): void {
    this.handlers.push(handler);
  }

  private async deliver(event: DomainEvent) {
    for (const handler of this.handlers) {
      for (let attempt = 1; ; attempt++) {
        try {
          await handler(event);
          break;
        } catch (err) {
          if (attempt >= 3) {
            this.logger.warn(`Dead-lettered ${event.type} ${event.id}: ${(err as Error).message}`);
            this.deadLetters.push(event);
            break;
          }
        }
      }
    }
  }
}
