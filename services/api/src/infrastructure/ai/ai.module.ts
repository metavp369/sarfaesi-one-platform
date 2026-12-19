import { Global, Module } from '@nestjs/common';
import { AI_PROVIDER } from './ai-provider.port.js';
import { NoopAIProvider } from './noop-ai.provider.js';

@Global()
@Module({ providers: [{ provide: AI_PROVIDER, useClass: NoopAIProvider }], exports: [AI_PROVIDER] })
export class AiModule {}
