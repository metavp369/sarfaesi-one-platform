/**
 * File validation before anything parses a downloaded file (ARCH §6.3 steps 1-2).
 * Checks the bytes, not the name or the server's Content-Type, and rejects
 * active content. A malware scanner (ClamAV or GuardDuty Malware Protection for
 * S3) plugs in through `MalwareScanner`; until one is configured, files are
 * recorded as `not_scanned` and still never executed or rendered.
 */
export type FileCheck =
  | {
      ok: true;
      contentType:
        'application/pdf' | 'image/jpeg' | 'image/png' | 'application/json' | 'text/html';
    }
  | { ok: false; reason: string };

export interface MalwareScanner {
  readonly name: string;
  scan(body: Buffer): Promise<'clean' | 'infected' | 'not_scanned'>;
}

export const MALWARE_SCANNER = Symbol('MALWARE_SCANNER');

export class NoMalwareScanner implements MalwareScanner {
  readonly name = 'none';
  scan(): Promise<'not_scanned'> {
    return Promise.resolve('not_scanned');
  }
}

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

export function checkDocument(body: Buffer): FileCheck {
  if (body.length === 0) return { ok: false, reason: 'empty file' };
  if (body.length > MAX_DOCUMENT_BYTES)
    return { ok: false, reason: `larger than ${MAX_DOCUMENT_BYTES} bytes` };
  if (body.subarray(0, 5).toString('latin1') === '%PDF-') {
    // JavaScript and auto-actions have no place in a sale notice.
    const head = body.toString('latin1');
    if (/\/JavaScript\b|\/JS\s*[(<]|\/Launch\b/.test(head))
      return { ok: false, reason: 'PDF contains active content' };
    return { ok: true, contentType: 'application/pdf' };
  }
  if (body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff)
    return { ok: true, contentType: 'image/jpeg' };
  if (body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ok: true, contentType: 'image/png' };
  }
  return { ok: false, reason: 'not a PDF, JPEG or PNG' };
}
