import { createHash } from 'node:crypto';
import * as cheerio from 'cheerio';
import type {
  ConnectorContext,
  ConnectorDescriptor,
  ListingPage,
  ListingSnapshot,
  SourceConnector,
} from '../connector.js';
import { normaliseForMatch, parseIndianDateTime } from '../normalise/values.js';

/**
 * Bank websites publish SARFAESI sale notices as PDFs linked from index pages
 * (SARFAESI Rules 8(6) and 9(1) require the notice on the lender's website).
 * They have no feed, so each bank connector is this generic reader plus a
 * small config: which pages to read and, where known, which part of the page
 * holds the notices. The facts come from the PDF, via OCR and extraction.
 */
export interface NoticeIndexConfig {
  descriptor: ConnectorDescriptor;
  institutionName: string;
  /** Index pages to read, in order. Each one is a page of the run. */
  indexUrls: string[];
  /** CSS selector for the region holding the notice list. Defaults to the whole body. */
  containerSelector?: string;
  /** CSS selector for notice links inside the container. Defaults to links to PDFs. */
  linkSelector?: string;
  /** CSS selector for a "next page" link, if the index is paginated. */
  nextSelector?: string;
}

/** Stable id for a notice: the PDF path without query string, hashed if very long. */
function noticeId(url: URL): string {
  const key = `${url.host}${url.pathname}`.toLowerCase();
  return key.length <= 180 ? key : createHash('sha256').update(key).digest('hex');
}

export class NoticeIndexConnector implements SourceConnector {
  readonly descriptor: ConnectorDescriptor;

  constructor(private readonly config: NoticeIndexConfig) {
    this.descriptor = config.descriptor;
  }

  async listPage(ctx: ConnectorContext, cursor: string | null): Promise<ListingPage> {
    if (!this.config.indexUrls.length) {
      throw new Error(`${this.descriptor.id} has no index URL configured`);
    }
    // Cursor is either "i:<n>" (nth configured index page) or "u:<url>" (a next link).
    let pageUrl: string;
    let index = 0;
    if (!cursor) pageUrl = this.config.indexUrls[0]!;
    else if (cursor.startsWith('u:')) {
      pageUrl = cursor.slice(2);
      index = -1;
    } else {
      index = Number(cursor.slice(2));
      pageUrl = this.config.indexUrls[index]!;
    }

    const res = await ctx.http.get(pageUrl);
    const { listings, nextUrl } = this.parseIndex(res.text(), res.url);

    let next: string | null = null;
    if (nextUrl) next = `u:${nextUrl}`;
    else if (index >= 0 && index + 1 < this.config.indexUrls.length) next = `i:${index + 1}`;
    return { listings, next };
  }

  parseIndex(
    html: string,
    pageUrl: string,
  ): { listings: ListingSnapshot[]; nextUrl: string | null } {
    const $ = cheerio.load(html);
    const container = this.config.containerSelector ? $(this.config.containerSelector) : $('body');
    const links = container.find(this.config.linkSelector ?? 'a[href]');
    const seen = new Set<string>();
    const listings: ListingSnapshot[] = [];

    links.each((_, el) => {
      const href = $(el).attr('href');
      if (!href) return;
      let url: URL;
      try {
        url = new URL(href, pageUrl);
      } catch {
        return;
      }
      if (!this.config.linkSelector && !/\.pdf$/i.test(url.pathname)) return;
      const id = noticeId(url);
      if (seen.has(id)) return;
      seen.add(id);

      const row = $(el).closest('tr, li, .row, article, div');
      const rowText = (row.length ? row.text() : $(el).text()).replace(/\s+/g, ' ').trim();
      const title = ($(el).text().replace(/\s+/g, ' ').trim() || rowText).slice(0, 300);
      const published = parseIndianDateTime(
        rowText.match(/\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/)?.[0] ?? null,
      );

      listings.push({
        connectorId: this.descriptor.id,
        externalId: id,
        sourceUrl: url.toString(),
        propertyRef: null,
        auctionRef: `${this.descriptor.id}:notice:${id}`,
        institutionType: 'bank',
        fields: {
          institutionName: {
            value: this.config.institutionName,
            evidence: `published on ${new URL(pageUrl).host}`,
            method: 'api',
            confidence: 1,
          },
          ...(title
            ? {
                title: {
                  value: title,
                  evidence: `link text: ${title}`,
                  method: 'rule' as const,
                  confidence: 0.5,
                },
              }
            : {}),
        },
        documents: [
          {
            url: url.toString(),
            label: 'sale notice',
            fileName: decodeURIComponent(url.pathname.split('/').pop() ?? ''),
          },
        ],
        raw: {
          pageUrl,
          href,
          title,
          rowText: rowText.slice(0, 1000),
          published,
          titleKey: normaliseForMatch(title),
        },
      });
    });

    let nextUrl: string | null = null;
    if (this.config.nextSelector) {
      const href = $(this.config.nextSelector).first().attr('href');
      if (href) nextUrl = new URL(href, pageUrl).toString();
    }
    return { listings, nextUrl };
  }
}
