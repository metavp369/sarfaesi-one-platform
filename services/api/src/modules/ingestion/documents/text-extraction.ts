import {
  DetectDocumentTextCommand,
  GetDocumentTextDetectionCommand,
  StartDocumentTextDetectionCommand,
  type Block,
  type TextractClient,
} from '@aws-sdk/client-textract';
import { extractText, getDocumentProxy } from 'unpdf';

/**
 * Turns a retrieved file into page text (ARCH §6.3 steps 2-4). Digital PDFs are
 * read from their text layer for free; scanned ones go to OCR. OCR sits behind
 * a port (ADR-011) so the provider can change.
 */
export interface PageText {
  method: 'text_layer' | 'ocr' | 'none';
  pages: string[];
  pageCount: number;
}

export interface OcrInput {
  body: Buffer;
  contentType: string;
  /** Object-storage location, for providers that read multi-page files from the bucket. */
  storageKey: string;
}

export interface OcrProvider {
  readonly name: string;
  recognise(input: OcrInput): Promise<string[]>;
}

export const OCR_PROVIDER = Symbol('OCR_PROVIDER');

/** Used until an OCR provider is configured: scanned notices are flagged for manual reading. */
export class NoOcrProvider implements OcrProvider {
  readonly name = 'none';
  recognise(): Promise<string[]> {
    return Promise.resolve([]);
  }
}

/**
 * Amazon Textract in ap-south-1. Images use the synchronous API; PDFs use the
 * asynchronous one, reading the file straight from the source-documents bucket.
 */
export class TextractOcrProvider implements OcrProvider {
  readonly name = 'textract';

  constructor(
    private readonly client: TextractClient,
    private readonly bucket: string,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
  ) {}

  async recognise(input: OcrInput): Promise<string[]> {
    if (input.contentType.startsWith('image/')) {
      const res = await this.client.send(
        new DetectDocumentTextCommand({ Document: { Bytes: input.body } }),
      );
      return [linesOf(res.Blocks ?? [])];
    }
    const start = await this.client.send(
      new StartDocumentTextDetectionCommand({
        DocumentLocation: { S3Object: { Bucket: this.bucket, Name: input.storageKey } },
      }),
    );
    const blocks: Block[] = [];
    let nextToken: string | undefined;
    for (let attempt = 0; attempt < 120;) {
      const res = await this.client.send(
        new GetDocumentTextDetectionCommand({ JobId: start.JobId!, NextToken: nextToken }),
      );
      if (res.JobStatus === 'IN_PROGRESS') {
        attempt++;
        await this.sleep(5_000);
        continue;
      }
      if (res.JobStatus !== 'SUCCEEDED' && res.JobStatus !== 'PARTIAL_SUCCESS') {
        throw new Error(`Textract job ${start.JobId} ${res.JobStatus}: ${res.StatusMessage ?? ''}`);
      }
      blocks.push(...(res.Blocks ?? []));
      nextToken = res.NextToken;
      if (!nextToken) break;
    }
    const byPage = new Map<number, Block[]>();
    for (const b of blocks) {
      const page = b.Page ?? 1;
      byPage.set(page, [...(byPage.get(page) ?? []), b]);
    }
    return [...byPage.keys()].sort((a, b) => a - b).map((p) => linesOf(byPage.get(p)!));
  }
}

function linesOf(blocks: Block[]): string {
  return blocks
    .filter((b) => b.BlockType === 'LINE' && b.Text)
    .map((b) => b.Text!)
    .join('\n');
}

/** Below this many characters per page, a PDF is treated as scanned. */
const MIN_CHARS_PER_PAGE = 80;

export async function extractPageText(input: OcrInput, ocr: OcrProvider): Promise<PageText> {
  if (input.contentType === 'application/pdf') {
    const pdf = await getDocumentProxy(new Uint8Array(input.body));
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const pages = text.map((t) => t.replace(/[ \t]+/g, ' ').trim());
    const chars = pages.reduce((n, p) => n + p.length, 0);
    if (chars >= MIN_CHARS_PER_PAGE * Math.max(1, totalPages)) {
      return { method: 'text_layer', pages, pageCount: totalPages };
    }
    const ocrPages = await ocr.recognise(input);
    return ocrPages.length
      ? { method: 'ocr', pages: ocrPages, pageCount: totalPages }
      : { method: 'none', pages: [], pageCount: totalPages };
  }
  if (input.contentType.startsWith('image/')) {
    const ocrPages = await ocr.recognise(input);
    return ocrPages.length
      ? { method: 'ocr', pages: ocrPages, pageCount: 1 }
      : { method: 'none', pages: [], pageCount: 1 };
  }
  return { method: 'none', pages: [], pageCount: 0 };
}
