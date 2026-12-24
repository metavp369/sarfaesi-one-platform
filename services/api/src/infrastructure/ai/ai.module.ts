import { Global, Logger, Module } from '@nestjs/common';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { AI_PROVIDER, type AIProvider } from './ai-provider.port.js';
import { AnthropicAIProvider } from './anthropic-ai.provider.js';
import { NoopAIProvider } from './noop-ai.provider.js';

@Global()
@Module({
  providers: [
    {
      provide: AI_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env): AIProvider => {
        if (env.AI_DRIVER === 'anthropic') {
          Logger.log(`AI provider: Anthropic ${env.AI_MODEL}`, 'AiModule');
          // Credentials come from the environment (ANTHROPIC_API_KEY or a workload identity).
          return new AnthropicAIProvider({ model: env.AI_MODEL });
        }
        return new NoopAIProvider();
      },
    },
  ],
  exports: [AI_PROVIDER],
})
export class AiModule {}
