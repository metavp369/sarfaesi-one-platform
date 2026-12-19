import { Global, Module } from '@nestjs/common';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { LocalQueueAdapter } from './local-queue.adapter.js';
import { QUEUE, type QueuePort } from './queue.port.js';
import { SqsQueueAdapter } from './sqs-queue.adapter.js';

@Global()
@Module({
  providers: [
    {
      provide: QUEUE,
      inject: [ENV],
      useFactory: (env: Env): QueuePort =>
        env.QUEUE_DRIVER === 'sqs'
          ? new SqsQueueAdapter(env.SQS_QUEUE_URL!, env.AWS_REGION)
          : new LocalQueueAdapter(),
    },
  ],
  exports: [QUEUE],
})
export class QueueModule {}
