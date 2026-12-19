import { NotImplementedException } from '@nestjs/common';
import type { AIProvider } from './ai-provider.port.js';

/** Placeholder until a provider adapter lands with the Intelligence module (Phase 3). */
export class NoopAIProvider implements AIProvider {
  classifyDocument(): never {
    throw new NotImplementedException('AI provider not configured');
  }
  extractFields(): never {
    throw new NotImplementedException('AI provider not configured');
  }
  explainNotice(): never {
    throw new NotImplementedException('AI provider not configured');
  }
  generateReport(): never {
    throw new NotImplementedException('AI provider not configured');
  }
}
