import { describe, expect, it } from 'vitest';
import { PoliteHttpClient, SourceAccessError, SourceRefusedError } from './polite-http-client.js';
import { parseRobots } from './robots.js';

describe('parseRobots', () => {
  const txt = `
User-agent: *
Disallow: /private/
Allow: /private/notices$
Crawl-delay: 4

User-agent: SarfaesiOneBot
Disallow: /api/
`;
  it('prefers the group naming our bot', () => {
    const p = parseRobots(txt, 'SarfaesiOneBot/0.1');
    expect(p.isAllowed('/api/v1/x')).toBe(false);
    expect(p.isAllowed('/private/x')).toBe(true);
  });

  it('applies longest match and crawl delay for everyone else', () => {
    const p = parseRobots(txt, 'OtherBot/1.0');
    expect(p.isAllowed('/private/x')).toBe(false);
    expect(p.isAllowed('/private/notices')).toBe(true);
    expect(p.crawlDelaySeconds).toBe(4);
  });

  it('treats an empty Disallow as allow-all', () => {
    expect(
      parseRobots('User-agent: *\nDisallow:', 'SarfaesiOneBot/0.1').isAllowed('/anything'),
    ).toBe(true);
  });
});

function fakeFetch(
  routes: Record<
    string,
    Array<{ status: number; body?: string; headers?: Record<string, string> }>
  >,
) {
  const calls: string[] = [];
  const impl = (async (input: string | URL) => {
    const url = String(input);
    calls.push(url);
    const queue = routes[url];
    const next = queue && queue.length > 1 ? queue.shift()! : queue?.[0];
    if (!next) return new Response('not found', { status: 404 });
    return new Response(next.body ?? '', { status: next.status, headers: next.headers });
  }) as typeof fetch;
  return { impl, calls };
}

function client(
  routes: Parameters<typeof fakeFetch>[0],
  over: Partial<ConstructorParameters<typeof PoliteHttpClient>[0]> = {},
) {
  const { impl, calls } = fakeFetch(routes);
  let clock = 0;
  const sleeps: number[] = [];
  const c = new PoliteHttpClient({
    minIntervalMs: 5_000,
    maxPages: 10,
    fetch: impl,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    ...over,
  });
  return { c, calls, sleeps };
}

describe('PoliteHttpClient', () => {
  it('refuses URLs robots.txt disallows, without requesting them', async () => {
    const { c, calls } = client({
      'https://bank.example/robots.txt': [
        { status: 200, body: 'User-agent: *\nDisallow: /secret' },
      ],
    });
    await expect(c.get('https://bank.example/secret/list')).rejects.toBeInstanceOf(
      SourceRefusedError,
    );
    expect(calls).toEqual(['https://bank.example/robots.txt']);
  });

  it('spaces requests to a host and honours Crawl-delay', async () => {
    const { c, sleeps } = client({
      'https://bank.example/robots.txt': [{ status: 200, body: 'User-agent: *\nCrawl-delay: 9' }],
      'https://bank.example/a': [{ status: 200, body: 'a' }],
      'https://bank.example/b': [{ status: 200, body: 'b' }],
    });
    await c.get('https://bank.example/a');
    await c.get('https://bank.example/b');
    expect(sleeps).toContain(9_000);
  });

  it('retries 429 using Retry-After, then succeeds', async () => {
    const { c, sleeps } = client({
      'https://bank.example/robots.txt': [{ status: 404 }],
      'https://bank.example/list': [
        { status: 429, headers: { 'retry-after': '30' } },
        { status: 200, body: '{"ok":true}' },
      ],
    });
    const res = await c.get('https://bank.example/list');
    expect(res.json()).toEqual({ ok: true });
    expect(sleeps).toContain(30_000);
  });

  it('stops on 403 instead of trying to get round it', async () => {
    const { c, calls } = client({
      'https://bank.example/robots.txt': [{ status: 404 }],
      'https://bank.example/list': [{ status: 403 }],
    });
    await expect(c.get('https://bank.example/list')).rejects.toBeInstanceOf(SourceRefusedError);
    expect(calls.filter((u) => u.endsWith('/list'))).toHaveLength(1);
  });

  it('assumes everything is disallowed while robots.txt returns 5xx', async () => {
    const { c } = client({ 'https://bank.example/robots.txt': [{ status: 503 }] });
    await expect(c.get('https://bank.example/list')).rejects.toBeInstanceOf(SourceRefusedError);
  });

  it('enforces the page budget but not for documents', async () => {
    const { c } = client(
      {
        'https://bank.example/robots.txt': [{ status: 404 }],
        'https://bank.example/p': [{ status: 200, body: 'x' }],
        'https://bank.example/n.pdf': [{ status: 200, body: '%PDF-' }],
      },
      { maxPages: 1 },
    );
    await c.get('https://bank.example/p');
    await c.get('https://bank.example/n.pdf', { countsAsPage: false });
    await expect(c.get('https://bank.example/p')).rejects.toBeInstanceOf(SourceAccessError);
  });

  it('identifies itself as a bot', async () => {
    let ua = '';
    const c = new PoliteHttpClient({
      minIntervalMs: 0,
      maxPages: 5,
      sleep: async () => undefined,
      fetch: (async (_u: string, init?: RequestInit) => {
        ua = (init?.headers as Record<string, string>)['user-agent'] ?? '';
        return new Response('', { status: 404 });
      }) as typeof fetch,
    });
    await c.get('https://bank.example/x').catch(() => undefined);
    expect(ua).toMatch(/^SarfaesiOneBot\//);
  });
});
