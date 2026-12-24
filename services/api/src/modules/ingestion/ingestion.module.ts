import { S3Client } from '@aws-sdk/client-s3';
import { TextractClient } from '@aws-sdk/client-textract';
import { Module } from '@nestjs/common';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { OutboxService } from '../../infrastructure/outbox/outbox.service.js';
import { AuditModule } from '../audit/audit.module.js';
import { ALL_CONNECTORS, ConnectorRegistry } from '../integrations/registry.js';
import { MALWARE_SCANNER, NoMalwareScanner } from './documents/file-check.js';
import { NoOcrProvider, OCR_PROVIDER, TextractOcrProvider } from './documents/text-extraction.js';
import { IngestionController } from './ingestion.controller.js';
import { CONNECTOR_REGISTRY, IngestionService } from './pipeline/ingestion.service.js';
import { DOCUMENT_STORE, LocalDocumentStore, S3DocumentStore } from './storage/document-store.js';

@Module({
  imports: [AuditModule],
  controllers: [IngestionController],
  providers: [
    IngestionService,
    OutboxService,
    {
      provide: CONNECTOR_REGISTRY,
      inject: [ENV],
      useFactory: (env: Env) =>
        new ConnectorRegistry(ALL_CONNECTORS, env.INGESTION_ENABLED_CONNECTORS),
    },
    {
      provide: DOCUMENT_STORE,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.DOCUMENT_STORE_DRIVER === 's3'
          ? new S3DocumentStore(
              env.SOURCE_DOCUMENTS_BUCKET!,
              new S3Client({ region: env.AWS_REGION }),
              env.SOURCE_DOCUMENTS_KMS_KEY_ID,
            )
          : new LocalDocumentStore(env.DOCUMENT_STORE_DIR),
    },
    {
      provide: OCR_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.OCR_DRIVER === 'textract'
          ? new TextractOcrProvider(
              new TextractClient({ region: env.AWS_REGION }),
              env.SOURCE_DOCUMENTS_BUCKET!,
            )
          : new NoOcrProvider(),
    },
    { provide: MALWARE_SCANNER, useClass: NoMalwareScanner },
  ],
  exports: [IngestionService],
})
export class IngestionModule {}
