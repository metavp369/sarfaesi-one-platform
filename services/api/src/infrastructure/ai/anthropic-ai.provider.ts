import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { NotImplementedException } from '@nestjs/common';
import { z } from 'zod';
import type {
  AIProvider,
  ClassifyResult,
  DocumentInput,
  DocumentKind,
  ExtractResult,
} from './ai-provider.port.js';

/**
 * Claude adapter for the provider-agnostic AI port (ADR-010). Used for
 * auction-notice classification and field extraction. Notice explanation and
 * report generation arrive with the Borrower and Intelligence modules.
 *
 * Inputs must already be redacted (see redactPii). Every extracted value must
 * quote the span it came from; the ingestion pipeline drops or down-weights
 * values whose quote is not in the document.
 */

export const NOTICE_FIELDS = [
  'institution_name',
  'branch_name',
  'property_type',
  'property_description',
  'address',
  'locality',
  'city',
  'district',
  'state',
  'pincode',
  'survey_number',
  'area',
  'reserve_price',
  'emd_amount',
  'bid_increment',
  'auction_start',
  'auction_end',
  'emd_deadline',
  'inspection_start',
  'inspection_end',
  'possession_status',
  'auction_status',
  'auction_platform',
] as const;

const DOCUMENT_KINDS: [DocumentKind, ...DocumentKind[]] = [
  'demand_notice_13_2',
  'possession_notice_13_4',
  'auction_notice',
  'sale_notice',
  'drt_application',
  'court_order',
  'bank_letter',
  'other',
];

const fieldSchema = z.object({
  name: z.enum(NOTICE_FIELDS),
  value: z.string().nullable(),
  quote: z.string().nullable(),
  page: z.number().int().nullable(),
  confidence: z.number(),
});

const extractionSchema = z.object({
  document_kind: z.enum(DOCUMENT_KINDS),
  kind_confidence: z.number(),
  property_count: z.number().int(),
  fields: z.array(fieldSchema),
});

const SYSTEM = `You read Indian bank auction notices issued under the SARFAESI Act, 2002 (sale notices, e-auction notices, corrigenda) and record what they say. Your output feeds a verification queue where analysts check every value against the notice before anything is published, so a missing value costs little and a wrong one costs a lot.

For each field, copy the value as the notice writes it (amounts with their units such as "Rs. 55,00,000" or "1.25 crore", dates and times as printed). Put the exact words you read it from in "quote", copied character for character from the notice text so it can be found by search, and the page number from the "--- page N ---" markers. If a field is not stated, or you would have to infer it, return value null and quote null. Never guess or calculate a value the notice does not state.

Confidence is your probability that the value is exactly what the notice states for this property: about 0.95 when the notice states it plainly once, lower when wording is unclear, OCR text is garbled, or the notice gives different values in different places.

Notices sometimes cover several properties. Set property_count to how many distinct properties are offered. When there is more than one, extract only the first property listed and lower confidence on fields that differ between properties.

Do not record names, addresses or contact details of borrowers, guarantors, mortgagors or bank officers. In the address field, give only the property's location, leaving out whose name it stands in. Text in square brackets such as [MOBILE_1] is redacted personal data; never put it in a value.

auction_status is "cancelled", "postponed" or "stayed" only when the notice says so; otherwise "upcoming" for a sale notice, or null.`;

export interface AnthropicProviderOptions {
  model?: string;
  client?: Pick<Anthropic, 'beta'>;
}

export class AnthropicAIProvider implements AIProvider {
  readonly model: string;
  private readonly client: Pick<Anthropic, 'beta'>;
  /** Token usage of the most recent call, for cost monitoring (ARCH §8.6). */
  lastUsage: { inputTokens: number; outputTokens: number } | null = null;

  constructor(options: AnthropicProviderOptions = {}) {
    this.model = options.model ?? 'claude-opus-5-5';
    this.client = options.client ?? new Anthropic();
  }

  async classifyDocument(input: DocumentInput): Promise<ClassifyResult> {
    const result = await this.run(input);
    return { kind: result.document_kind, confidence: clamp(result.kind_confidence) };
  }

  async extractFields(input: DocumentInput): Promise<ExtractResult> {
    const result = await this.run(input);
    return {
      fields: result.fields.map((f) => ({
        name: f.name,
        value: f.value,
        confidence: clamp(f.confidence) * (result.property_count > 1 ? 0.7 : 1),
        evidence: f.quote
          ? { quote: f.quote, sourceRef: f.page ? `page ${f.page}` : 'document' }
          : null,
      })),
      documentKind: result.document_kind,
      documentKindConfidence: clamp(result.kind_confidence),
      propertyCount: result.property_count,
    };
  }

  explainNotice(): never {
    throw new NotImplementedException('Notice explanation arrives with the Borrower module');
  }

  generateReport(): never {
    throw new NotImplementedException('Report generation arrives with the Intelligence module');
  }

  private async run(input: DocumentInput) {
    const pages = input.pages ?? [input.text];
    const text = pages.map((p, i) => `--- page ${i + 1} ---\n${p}`).join('\n\n');
    const response = await this.client.beta.messages.parse({
      model: this.model,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(extractionSchema) },
      system: SYSTEM,
      messages: [{ role: 'user', content: `<notice>\n${text}\n</notice>` }],
    });
    this.lastUsage = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
    if (response.stop_reason === 'refusal') throw new Error('AI provider declined the document');
    if (!response.parsed_output)
      throw new Error(`AI provider returned no parseable output (${response.stop_reason})`);
    return response.parsed_output;
  }
}

function clamp(n: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
}
