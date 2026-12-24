import { describe, expect, it, vi } from 'vitest';
import { AnthropicAIProvider } from './anthropic-ai.provider.js';

function fakeClient(output: unknown, stop_reason = 'end_turn') {
  const parse = vi.fn().mockResolvedValue({
    parsed_output: output,
    stop_reason,
    usage: { input_tokens: 1200, output_tokens: 300 },
  });
  return { client: { beta: { messages: { parse } } } as never, parse };
}

describe('AnthropicAIProvider', () => {
  const output = {
    document_kind: 'sale_notice',
    kind_confidence: 0.97,
    property_count: 1,
    fields: [
      {
        name: 'reserve_price',
        value: 'Rs. 55,00,000/-',
        quote: 'Reserve Price: Rs. 55,00,000/-',
        page: 1,
        confidence: 0.96,
      },
      { name: 'city', value: null, quote: null, page: null, confidence: 0 },
    ],
  };

  it('asks for structured output with page-marked text and the configured model', async () => {
    const { client, parse } = fakeClient(output);
    const provider = new AnthropicAIProvider({ client, model: 'claude-opus-5-5' });
    const res = await provider.extractFields({ text: 'a\n\nb', pages: ['page one', 'page two'] });

    const req = parse.mock.calls[0]![0];
    expect(req.model).toBe('claude-opus-5-5');
    expect(req.fallbacks).toBe('default');
    expect(req.output_config.effort).toBe('medium');
    expect(req.output_config.format).toBeDefined();
    expect(req.messages[0].content).toContain('--- page 2 ---\npage two');
    expect(res.documentKind).toBe('sale_notice');
    expect(res.fields[0]).toEqual({
      name: 'reserve_price',
      value: 'Rs. 55,00,000/-',
      confidence: 0.96,
      evidence: { quote: 'Reserve Price: Rs. 55,00,000/-', sourceRef: 'page 1' },
    });
    expect(res.fields[1]!.evidence).toBeNull();
    expect(provider.lastUsage).toEqual({ inputTokens: 1200, outputTokens: 300 });
  });

  it('discounts confidence when a notice offers several properties', async () => {
    const { client } = fakeClient({ ...output, property_count: 3 });
    const res = await new AnthropicAIProvider({ client }).extractFields({ text: 'x' });
    expect(res.fields[0]!.confidence).toBeCloseTo(0.672);
  });

  it('fails loudly on a refusal instead of returning empty fields', async () => {
    const { client } = fakeClient(null, 'refusal');
    await expect(new AnthropicAIProvider({ client }).extractFields({ text: 'x' })).rejects.toThrow(
      /declined/,
    );
  });
});
