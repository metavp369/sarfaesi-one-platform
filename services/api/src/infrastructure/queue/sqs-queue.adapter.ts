import { SendMessageCommand, SQSClient } from '@aws-sdk/client-sqs';
import type { DomainEvent } from '@sarfaesi/shared-types';
import type { QueuePort } from './queue.port.js';

/** Amazon SQS publisher. FIFO queues get group and deduplication ids. */
export class SqsQueueAdapter implements QueuePort {
  private readonly client: SQSClient;

  constructor(
    private readonly queueUrl: string,
    region: string,
  ) {
    this.client = new SQSClient({ region });
  }

  async publish(
    event: DomainEvent,
    options: { deduplicationId?: string; delaySeconds?: number } = {},
  ) {
    const fifo = this.queueUrl.endsWith('.fifo');
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: this.queueUrl,
        MessageBody: JSON.stringify(event),
        MessageAttributes: {
          type: { DataType: 'String', StringValue: event.type },
          version: { DataType: 'Number', StringValue: String(event.version) },
        },
        ...(fifo
          ? {
              MessageGroupId: event.aggregateId,
              MessageDeduplicationId: options.deduplicationId ?? event.id,
            }
          : { DelaySeconds: options.delaySeconds }),
      }),
    );
  }
}
