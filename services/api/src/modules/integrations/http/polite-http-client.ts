import { allowAllRobots, parseRobots, type RobotsPolicy } from './robots.js';

export const BOT_USER_AGENT = 'SarfaesiOneBot/0.1 (+https://sarfaesione.com/bot)';

export class SourceAccessError extends Error {
  constructor(
    message: string,
    readonly url: string,
    readonly status: number | null,
    /** True when retrying later may help (timeouts, 5xx, 429). */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'SourceAccessError';
  }
}

/** The source told us not to fetch this URL (robots.txt), or refused us (401/403). */
export class SourceRefusedError extends SourceAccessError {
  constructor(message: string, url: string, status: number | null) {
    super(message, url, status, false);
    this.name = 'SourceRefusedError';
  }
}

export interface HttpResponse {
  url: string;
  status: number;
  contentType: string | null;
  body: Buffer;
  text(): string;
  json<T = unknown>(): T;
}

export interface PoliteHttpOptions {
  minIntervalMs: number;
  maxPages: number;
  maxBytes?: number;
  timeoutMs?: number;
  maxRetries?: number;
  userAgent?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  json?: unknown;
  headers?: Record<string, string>;
  /** Documents (PDFs, images) do not count against the per-run page budget. */
  countsAsPage?: boolean;
}

/**
 * The only way a connector reaches the network. It:
 * - identifies itself honestly (never a browser user agent);
 * - reads and obeys robots.txt, including Crawl-delay;
 * - spaces requests to one host by at least `minIntervalMs`, one at a time;
 * - backs off on 429/5xx (honouring Retry-After) and stops on 401/403 rather
 *   than trying to get round an access decision;
 * - caps pages per run and bytes per response.
 */
export class PoliteHttpClient {
  private readonly robots = new Map<string, Promise<RobotsPolicy>>();
  private readonly lastRequestAt = new Map<string, number>();
  private queue: Promise<unknown> = Promise.resolve();
  private pages = 0;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly userAgent: string;

  constructor(private readonly opts: PoliteHttpOptions) {
    this.fetchImpl = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = opts.now ?? Date.now;
    this.userAgent = opts.userAgent ?? BOT_USER_AGENT;
  }

  get pagesFetched(): number {
    return this.pages;
  }

  get(url: string, options: Omit<RequestOptions, 'method' | 'json'> = {}): Promise<HttpResponse> {
    return this.request(url, { ...options, method: 'GET' });
  }

  postJson(url: string, json: unknown, options: Omit<RequestOptions, 'method' | 'json'> = {}) {
    return this.request(url, { ...options, method: 'POST', json });
  }

  /** Requests are serialised: a connector never has two in flight. */
  request(url: string, options: RequestOptions = {}): Promise<HttpResponse> {
    const run = this.queue.then(() => this.execute(url, options));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async execute(url: string, options: RequestOptions): Promise<HttpResponse> {
    const target = new URL(url);
    const countsAsPage = options.countsAsPage ?? true;
    if (countsAsPage && this.pages >= this.opts.maxPages) {
      throw new SourceAccessError(`Page budget of ${this.opts.maxPages} reached`, url, null, false);
    }
    const policy = await this.robotsFor(target);
    if (!policy.isAllowed(target.pathname + target.search)) {
      throw new SourceRefusedError(`robots.txt disallows ${target.pathname}`, url, null);
    }
    const interval = Math.max(this.opts.minIntervalMs, (policy.crawlDelaySeconds ?? 0) * 1000);

    const maxRetries = this.opts.maxRetries ?? 3;
    for (let attempt = 0; ; attempt++) {
      await this.waitTurn(target.host, interval);
      if (countsAsPage && attempt === 0) this.pages++;
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method: options.method ?? 'GET',
          headers: {
            'user-agent': this.userAgent,
            accept: 'application/json, text/html, application/pdf;q=0.9, */*;q=0.5',
            ...(options.json !== undefined ? { 'content-type': 'application/json' } : {}),
            ...options.headers,
          },
          body: options.json !== undefined ? JSON.stringify(options.json) : undefined,
          redirect: 'follow',
          signal: AbortSignal.timeout(this.opts.timeoutMs ?? 30_000),
        });
      } catch (err) {
        if (attempt < maxRetries) {
          await this.sleep(this.backoff(attempt));
          continue;
        }
        throw new SourceAccessError(`Network error: ${(err as Error).message}`, url, null, true);
      }

      if (res.status === 401 || res.status === 403) {
        throw new SourceRefusedError(`Source refused access (${res.status})`, url, res.status);
      }
      if (res.status === 429 || res.status >= 500) {
        if (attempt < maxRetries) {
          const retryAfter = Number(res.headers.get('retry-after'));
          await this.sleep(
            Number.isFinite(retryAfter) && retryAfter > 0
              ? Math.min(retryAfter * 1000, 10 * 60_000)
              : this.backoff(attempt),
          );
          continue;
        }
        throw new SourceAccessError(`Source returned ${res.status}`, url, res.status, true);
      }
      if (res.status >= 400) {
        throw new SourceAccessError(`Source returned ${res.status}`, url, res.status, false);
      }
      const body = await this.readCapped(res, url);
      return {
        url: res.url || url,
        status: res.status,
        contentType: res.headers.get('content-type'),
        body,
        text: () => body.toString('utf8'),
        json: <T>() => JSON.parse(body.toString('utf8')) as T,
      };
    }
  }

  private backoff(attempt: number): number {
    return Math.min(2 ** attempt * 2_000, 60_000);
  }

  private async waitTurn(host: string, interval: number) {
    const last = this.lastRequestAt.get(host);
    if (last !== undefined) {
      const wait = last + interval - this.now();
      if (wait > 0) await this.sleep(wait);
    }
    this.lastRequestAt.set(host, this.now());
  }

  private async readCapped(res: Response, url: string): Promise<Buffer> {
    const max = this.opts.maxBytes ?? 25 * 1024 * 1024;
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > max) {
      throw new SourceAccessError(
        `Response of ${declared} bytes exceeds ${max}`,
        url,
        res.status,
        false,
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > max) {
      throw new SourceAccessError(
        `Response of ${buf.length} bytes exceeds ${max}`,
        url,
        res.status,
        false,
      );
    }
    return buf;
  }

  private robotsFor(target: URL): Promise<RobotsPolicy> {
    const origin = target.origin;
    let policy = this.robots.get(origin);
    if (!policy) {
      policy = this.loadRobots(origin);
      this.robots.set(origin, policy);
    }
    return policy;
  }

  private async loadRobots(origin: string): Promise<RobotsPolicy> {
    const url = `${origin}/robots.txt`;
    await this.waitTurn(new URL(origin).host, this.opts.minIntervalMs);
    try {
      const res = await this.fetchImpl(url, {
        headers: { 'user-agent': this.userAgent },
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 30_000),
      });
      // RFC 9309 §2.3.1: a 4xx means no restrictions; a 5xx or network failure
      // means assume everything is disallowed until we can read it.
      if (res.status >= 500) return { isAllowed: () => false, crawlDelaySeconds: null };
      if (res.status >= 400) return allowAllRobots;
      return parseRobots(await res.text(), this.userAgent);
    } catch {
      return { isAllowed: () => false, crawlDelaySeconds: null };
    }
  }
}
