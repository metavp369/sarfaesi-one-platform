import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from './config/config.module.js';
import { AiModule } from './infrastructure/ai/ai.module.js';
import { DatabaseModule } from './infrastructure/database/database.module.js';
import { DatabaseService } from './infrastructure/database/database.service.js';
import { IngestionModule } from './modules/ingestion/ingestion.module.js';
import { IngestionService } from './modules/ingestion/pipeline/ingestion.service.js';

@Module({ imports: [ConfigModule, DatabaseModule, AiModule, IngestionModule] })
class IngestionWorkerModule {}

/**
 * Background worker for scheduled collection (ARCH §6.1 C, §24: workers scale
 * apart from the API).
 *
 *   node dist/src/ingestion-worker.js run <connector-id>   one run, then exit
 *   node dist/src/ingestion-worker.js schedule             run due connectors forever
 *
 * Connectors the compliance gate blocks are skipped (and logged once per run attempt).
 */
async function main() {
  const [command, arg] = process.argv.slice(2);
  const app = await NestFactory.createApplicationContext(IngestionWorkerModule, {
    bufferLogs: false,
  });
  app.enableShutdownHooks();
  const ingestion = app.get(IngestionService);
  const log = new Logger('IngestionWorker');

  if (command === 'run' && arg) {
    const summary = await ingestion.runConnector(arg, 'manual');
    log.log(JSON.stringify(summary));
    await app.close();
    process.exit(summary.status === 'failed' ? 1 : 0);
  }

  if (command !== 'schedule') {
    log.error('Usage: ingestion-worker run <connector-id> | schedule');
    await app.close();
    process.exit(2);
  }

  const db = app.get(DatabaseService);
  let stopping = false;
  process.on('SIGTERM', () => (stopping = true));
  while (!stopping) {
    for (const connector of ingestion.registry.list()) {
      const d = connector.descriptor;
      if (!ingestion.registry.decide(d.id).runnable) continue;
      const { rows } = await db.transaction((tx) =>
        tx.query<{ due: boolean }>(
          `SELECT coalesce(max(started_at) < now() - make_interval(mins => $2), true) AS due
             FROM ingestion.connector_runs WHERE connector = $1 AND status <> 'blocked'`,
          [d.id, d.schedule.intervalMinutes],
        ),
      );
      if (!rows[0]?.due) continue;
      const summary = await ingestion.runConnector(d.id, 'schedule');
      log.log(`${d.id}: ${summary.status} ${JSON.stringify(summary.counts)}`);
    }
    await new Promise((r) => setTimeout(r, 60_000));
  }
  await app.close();
}

void main();
