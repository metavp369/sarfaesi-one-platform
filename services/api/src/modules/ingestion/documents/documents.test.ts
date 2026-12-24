import { describe, expect, it } from 'vitest';
import { buildPdf, SALE_NOTICE_PAGES } from '../../../../test/fixtures/ingestion/sale-notice.js';
import { checkDocument } from './file-check.js';
import { extractPageText, NoOcrProvider, type OcrProvider } from './text-extraction.js';

describe('checkDocument', () => {
  it('accepts PDFs and images by their bytes', () => {
    expect(checkDocument(buildPdf(['x']))).toEqual({ ok: true, contentType: 'application/pdf' });
    expect(checkDocument(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toEqual({
      ok: true,
      contentType: 'image/jpeg',
    });
  });

  it('rejects HTML posing as a PDF and PDFs with active content', () => {
    expect(checkDocument(Buffer.from('<html>login</html>'))).toMatchObject({ ok: false });
    expect(
      checkDocument(
        Buffer.from('%PDF-1.4\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>'),
      ),
    ).toMatchObject({
      ok: false,
      reason: 'PDF contains active content',
    });
  });
});

describe('extractPageText', () => {
  it('reads a digital PDF from its text layer', async () => {
    const res = await extractPageText(
      { body: buildPdf(SALE_NOTICE_PAGES), contentType: 'application/pdf', storageKey: 'k' },
      new NoOcrProvider(),
    );
    expect(res.method).toBe('text_layer');
    expect(res.pageCount).toBe(2);
    expect(res.pages[0]).toContain('Reserve Price: Rs. 55,00,000/-');
    expect(res.pages[1]).toContain('Date and time of e-auction: 15/01/2027');
  });

  it('sends a PDF with no text layer to OCR', async () => {
    const ocr: OcrProvider = {
      name: 'fake',
      recognise: async () => ['RESERVE PRICE Rs. 10,00,000'],
    };
    const res = await extractPageText(
      { body: buildPdf(['']), contentType: 'application/pdf', storageKey: 'k' },
      ocr,
    );
    expect(res).toMatchObject({ method: 'ocr', pages: ['RESERVE PRICE Rs. 10,00,000'] });
  });
});
