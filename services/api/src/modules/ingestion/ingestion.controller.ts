import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  NotFoundException,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from '@sarfaesi/validation';
import type { AuthContext } from '../../common/auth-context.js';
import { Auth, RequirePermissions } from '../../common/decorators.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { DatabaseService } from '../../infrastructure/database/database.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { ConnectorRegistry } from '../integrations/registry.js';
import { CONNECTOR_REGISTRY, IngestionService } from './pipeline/ingestion.service.js';

const runSchema = z.object({ connector: z.string().min(1).max(100) });
const listSchema = z.object({
  connector: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** Operations view of the source connectors. The verification console builds on this. */
@ApiTags('admin: ingestion')
@ApiBearerAuth()
@Controller('admin/ingestion')
export class IngestionController {
  private readonly logger = new Logger(IngestionController.name);

  constructor(
    private readonly ingestion: IngestionService,
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    @Inject(CONNECTOR_REGISTRY) private readonly registry: ConnectorRegistry,
  ) {}

  /** Every connector, its compliance review, and whether the gate would let it run. */
  @Get('connectors')
  @RequirePermissions('source:manage')
  async connectors() {
    const { rows } = await this.db.transaction((tx) =>
      tx.query<{ connector: string; status: string; started_at: Date; listings_seen: number }>(
        `SELECT DISTINCT ON (connector) connector, status, started_at, listings_seen
           FROM ingestion.connector_runs ORDER BY connector, started_at DESC`,
      ),
    );
    const last = new Map(rows.map((r) => [r.connector, r]));
    return this.registry.list().map((c) => {
      const decision = this.registry.decide(c.descriptor.id);
      return {
        ...c.descriptor,
        runnable: decision.runnable,
        blockedReason: decision.runnable ? null : decision.reason,
        lastRun: last.get(c.descriptor.id) ?? null,
      };
    });
  }

  @Get('runs')
  @RequirePermissions('source:manage')
  async runs(@Query(new ZodValidationPipe(listSchema)) q: z.infer<typeof listSchema>) {
    const { rows } = await this.db.transaction((tx) =>
      tx.query(
        `SELECT * FROM ingestion.connector_runs WHERE ($1::text IS NULL OR connector = $1)
          ORDER BY started_at DESC LIMIT $2`,
        [q.connector ?? null, q.limit],
      ),
    );
    return rows;
  }

  /** Starts a run in the background. Still subject to the compliance gate. */
  @Post('runs')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequirePermissions('source:manage')
  async run(
    @Body(new ZodValidationPipe(runSchema)) body: z.infer<typeof runSchema>,
    @Auth() auth: AuthContext,
  ) {
    if (!this.registry.get(body.connector))
      throw new NotFoundException(`Unknown connector ${body.connector}`);
    const decision = this.registry.decide(body.connector);
    await this.audit.record({
      action: 'ingestion.run_requested',
      actorUserId: auth.userId,
      actorRoles: auth.roles,
      entityType: 'connector',
      outcome: decision.runnable ? 'success' : 'denied',
      metadata: {
        connector: body.connector,
        ...(decision.runnable ? {} : { reason: decision.reason }),
      },
    });
    if (!decision.runnable) {
      const summary = await this.ingestion.runConnector(body.connector, 'manual');
      return { accepted: false, runId: summary.runId, reason: decision.reason };
    }
    void this.ingestion
      .runConnector(body.connector, 'manual')
      .catch((err: Error) =>
        this.logger.error(`Manual run of ${body.connector} failed: ${err.message}`),
      );
    return { accepted: true };
  }
}
