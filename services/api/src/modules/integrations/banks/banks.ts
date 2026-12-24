import type { ConnectorDescriptor } from '../connector.js';
import { NoticeIndexConnector } from './notice-index.connector.js';

/**
 * Bank website connectors. All start disabled: none of these banks has given
 * permission, and the one whose terms were read (Bank of Baroda) forbids reuse
 * without it. Canara Bank and Union Bank of India also list their auctions on
 * BAANKNET, so a PSB Alliance agreement would cover them without these.
 *
 * Index URLs are the pages found on 2026-12-19 after the move to `.bank.in`
 * domains. None of the page layouts has been checked against a live capture
 * (`structureVerified: false`): the generic reader takes every PDF link on the
 * page, which is safe but noisy until a container selector is set.
 */
const politeBank = { minIntervalMs: 15_000, maxPagesPerRun: 40 };
const daily = { intervalMinutes: 24 * 60 };

function bank(
  id: string,
  displayName: string,
  baseUrl: string,
  compliance: ConnectorDescriptor['compliance'],
): ConnectorDescriptor {
  return {
    id: `banks/${id}`,
    version: '0.1.0',
    displayName,
    sourceType: 'bank_website',
    baseUrl,
    compliance,
    rateLimit: politeBank,
    schedule: daily,
    structureVerified: false,
  };
}

export const SBI_CONNECTOR = new NoticeIndexConnector({
  descriptor: bank('sbi', 'State Bank of India', 'https://sbi.bank.in', {
    termsUrl: null,
    termsReviewedOn: null,
    policy: 'not_reviewed',
    permissionReference: null,
    summary:
      'Terms not yet read. On 2026-12-19 sbi.bank.in returned 404 for the auction-notice pages and ' +
      'the home page to an ordinary browser, so the index URL below is unconfirmed.',
  }),
  institutionName: 'State Bank of India',
  indexUrls: ['https://sbi.bank.in/web/sbi-in-the-news/auction-notices/sarfaesi-and-others'],
});

export const BANK_OF_BARODA_CONNECTOR = new NoticeIndexConnector({
  descriptor: bank('bob', 'Bank of Baroda', 'https://bankofbaroda.bank.in', {
    termsUrl: 'https://bankofbaroda.bank.in/terms-and-conditions',
    termsReviewedOn: '2026-12-19',
    policy: 'requires_written_permission',
    permissionReference: null,
    summary:
      'Terms allow copying only for "informational, non-commercial, and personal use" and forbid ' +
      'copying, displaying or distributing site material "without the prior written permission of ' +
      'the Bank of Baroda". The notice list on /e-auction/e-auction-notices is rendered by script, ' +
      'so this reader will need the list endpoint once permission is granted.',
  }),
  institutionName: 'Bank of Baroda',
  indexUrls: ['https://bankofbaroda.bank.in/e-auction/e-auction-notices'],
});

export const CANARA_BANK_CONNECTOR = new NoticeIndexConnector({
  descriptor: bank('canara', 'Canara Bank', 'https://canarabank.bank.in', {
    termsUrl: null,
    termsReviewedOn: null,
    policy: 'not_reviewed',
    permissionReference: null,
    summary:
      'Terms not yet read. robots.txt allows everything except /web/guest/. Canara also lists its ' +
      'auctions on BAANKNET. Sale notices are published per state; Maharashtra is configured first ' +
      'for the pilot.',
  }),
  institutionName: 'Canara Bank',
  indexUrls: ['https://canarabank.bank.in/pages/maharashtra'],
});

export const UNION_BANK_CONNECTOR = new NoticeIndexConnector({
  descriptor: bank('union-bank', 'Union Bank of India', 'https://unionbankofindia.bank.in', {
    termsUrl: null,
    termsReviewedOn: null,
    policy: 'not_reviewed',
    permissionReference: null,
    summary:
      'Terms not yet read and the sale-notice index page has not been located. Union Bank lists its ' +
      'auctions on BAANKNET, which is the better route.',
  }),
  institutionName: 'Union Bank of India',
  indexUrls: [],
});
