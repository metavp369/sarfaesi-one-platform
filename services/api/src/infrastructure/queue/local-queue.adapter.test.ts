import type { DomainEvent } from '@sarfaesi/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { LocalQueueAdapter } from './local-queue.adapter.js';

const event = (id: string): DomainEvent => ({
  id,
  type: 'USER_REGISTERED',
  version: 1,
  occurredAt: new Date().toISOString(),
  aggregateType: 'user',
  aggregateId: 'u1',
  payload: {},
});

describe('LocalQueueAdapter', () => {
  it('delivers once per deduplication id', async () => {
    const q = new LocalQueueAdapter();
    const handler = vi.fn(async () => undefined);
    q.subscribe(handler);
    await q.publish(event('e1'));
    await q.publish(event('e1'));
    await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
  });

  it('dead-letters after three failed attempts', async () => {
    const q = new LocalQueueAdapter();
    const handler = vi.fn(async () => {
      throw new Error('boom');
    });
    q.subscribe(handler);
    await q.publish(event('e2'));
    await vi.waitFor(() => expect(q.deadLetters).toHaveLength(1));
    expect(handler).toHaveBeenCalledTimes(3);
  });
});
