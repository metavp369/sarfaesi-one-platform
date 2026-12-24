import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PoliteHttpClient } from './http/polite-http-client.js';
import {
  BaanknetConnector,
  mapBaanknetAuction,
  type BaanknetAuction,
} from './auction-platforms/baanknet/baanknet.connector.js';
import { NoticeIndexConnector } from './banks/notice-index.connector.js';
import { BANK_OF_BARODA_CONNECTOR } from './banks/banks.js';

const fixture = (name: string) =>
  readFileSync(new URL(`../../../test/fixtures/ingestion/${name}`, import.meta.url), 'utf8');
const listing = JSON.parse(fixture('baanknet-listing.json')) as {
  data: { data: Array<{ _source: BaanknetAuction }> };
};

describe('BAANKNET mapper', () => {
  const snap = mapBaanknetAuction(listing.data.data[0]!._source);

  it('maps prices, dates and location with their source keys as evidence', () => {
    expect(snap.externalId).toBe('auction:900001');
    expect(snap.auctionRef).toBe('baanknet:auction:900001');
    expect(snap.propertyRef).toBe('baanknet:property:700001');
    expect(snap.fields.reservePrice).toMatchObject({
      value: 5_500_000,
      method: 'api',
      evidence: 'reservePrice: 5500000',
    });
    expect(snap.fields.emdAmount?.value).toBe(550_000);
    expect(snap.fields.bidIncrement?.value).toBe(50_000);
    expect(snap.fields.auctionStartsAt?.value).toBe('2027-01-15T05:30:00.000Z');
    expect(snap.fields.emdDeadline?.value).toBe('2027-01-14T11:30:00.000Z');
    expect(snap.fields.city?.value).toBe('Pune');
    expect(snap.fields.pincode?.value).toBe('411001');
    expect(snap.fields.propertyType?.value).toBe('residential');
    expect(snap.fields.possessionStatus?.value).toBe('symbolic');
    expect(snap.fields.auctionStatus?.value).toBe('upcoming');
    expect(snap.fields.areaValue).toMatchObject({ value: 950, method: 'rule' });
    expect(snap.fields.areaUnit?.value).toBe('sq_ft');
    expect(snap.documents).toEqual([
      {
        url: 'https://cdn.baanknet.com/Production/Application-Documents/Generic-Instance/Auction/Auctioneer/auction-document/1/900001/1.pdf',
        label: 'SALE NOTICE',
        fileName: 'SALE NOTICE 900001.pdf',
      },
    ]);
  });

  it('never copies borrower or officer details into fields', () => {
    const values = JSON.stringify(Object.values(snap.fields).map((f) => [f?.value, f?.evidence]));
    expect(values).not.toMatch(
      /TEST BORROWER|9000000001|INSPECTION CONTACT|TEST OFFICER|Example Street/,
    );
  });

  it('pages through the listing API with the polite client', async () => {
    const bodies: unknown[] = [];
    const http = new PoliteHttpClient({
      minIntervalMs: 0,
      maxPages: 5,
      sleep: async () => undefined,
      fetch: (async (url: string, init?: RequestInit) => {
        if (url.endsWith('/robots.txt'))
          return new Response('User-agent: *\nDisallow:', { status: 200 });
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(fixture('baanknet-listing.json'), { status: 200 });
      }) as typeof fetch,
    });
    const page = await new BaanknetConnector().listPage({ http, now: () => new Date() }, null);
    expect(page.listings.map((l) => l.externalId)).toEqual(['auction:900001', 'auction:900002']);
    expect(page.next).toBeNull();
    expect(bodies[0]).toMatchObject({ pageNo: 1 });
  });
});

describe('bank notice index reader', () => {
  const connector = new NoticeIndexConnector({
    descriptor: BANK_OF_BARODA_CONNECTOR.descriptor,
    institutionName: 'Example Public Sector Bank',
    indexUrls: ['https://bank.example/sale-notices'],
    containerSelector: '#notices',
    nextSelector: 'a.next',
  });

  it('turns each distinct PDF link into a listing and follows the next link', () => {
    const { listings, nextUrl } = connector.parseIndex(
      fixture('bank-index.html'),
      'https://bank.example/sale-notices',
    );
    expect(listings.map((l) => l.externalId)).toEqual([
      'bank.example/documents/notices/2026/sale-notice-0001.pdf',
      'bank.example/documents/notices/2026/sale-notice-0002.pdf',
    ]);
    expect(listings[0]!.fields.institutionName?.value).toBe('Example Public Sector Bank');
    expect(listings[0]!.fields.title?.value).toBe('E-auction sale notice - Flat, Camp, Pune');
    expect(listings[0]!.documents[0]!.url).toBe(
      'https://bank.example/documents/notices/2026/sale-notice-0001.pdf',
    );
    expect(nextUrl).toBe('https://bank.example/sale-notices?page=2');
  });
});
