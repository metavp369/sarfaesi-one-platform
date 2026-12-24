import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import { RequestIdMiddleware } from './common/request-id.middleware.js';
import { ConfigModule } from './config/config.module.js';
import { AiModule } from './infrastructure/ai/ai.module.js';
import { CryptoModule } from './infrastructure/crypto/crypto.module.js';
import { DatabaseModule } from './infrastructure/database/database.module.js';
import { QueueModule } from './infrastructure/queue/queue.module.js';
import { SearchModule } from './infrastructure/search/search.module.js';
import { SmsModule } from './infrastructure/sms/sms.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { AuthGuard } from './modules/identity/auth.guard.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { IngestionModule } from './modules/ingestion/ingestion.module.js';
import { PermissionsGuard } from './modules/permissions/permissions.guard.js';
import { PermissionsModule } from './modules/permissions/permissions.module.js';

@Module({
  imports: [
    ConfigModule,
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
    DatabaseModule,
    QueueModule,
    SearchModule,
    SmsModule,
    CryptoModule,
    AiModule,
    AuditModule,
    PermissionsModule,
    IdentityModule,
    HealthModule,
    IngestionModule,
  ],
  providers: [
    // Order matters: rate limit, then authenticate, then authorise.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useExisting: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*path');
  }
}
