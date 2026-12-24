/** Synthetic sale-notice text in the usual Rule 8(6) layout. Every name and number is invented. */
export const SALE_NOTICE_PAGES = [
  `EXAMPLE PUBLIC SECTOR BANK
Pune Camp Branch, 1 Example Road, Pune 411001
E-AUCTION SALE NOTICE
Sale of immovable assets under the Securitisation and Reconstruction of Financial Assets and Enforcement of Security Interest Act, 2002 read with proviso to Rule 8(6) of the Security Interest (Enforcement) Rules, 2002.
Notice is hereby given to the public in general and in particular to the Borrower(s) and Guarantor(s) that the below described immovable property mortgaged to the Secured Creditor, the symbolic possession of which has been taken by the Authorised Officer, will be sold on "As is where is" basis.
Borrower: Mr. Test Borrower, mobile 98765 43210, PAN ABCPT1234Q
Description of the property: Residential flat No. 302, Third Floor, Sunrise Residency, Survey No. 45/2, Camp, Pune, PIN 411001, admeasuring 950 sq ft carpet area.
Reserve Price: Rs. 55,00,000/-
Earnest Money Deposit (EMD): Rs. 5,50,000/-
Bid Increment Amount: Rs. 50,000/-`,
  `Date and time of e-auction: 15/01/2027 from 11:00 AM to 01:00 PM with unlimited extension of 5 minutes.
Last date for submission of EMD: 14/01/2027 up to 05:00 PM
Date of inspection of the property: 08/01/2027 between 11:00 AM and 04:00 PM
The auction will be conducted through the e-auction platform BAANKNET.
Authorised Officer`,
];

/** Builds a small valid PDF whose text layer holds `pages`, one PDF page each. */
export function buildPdf(pages: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const objects: string[] = [];
  const pageIds: number[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  let next = 4;
  for (const text of pages) {
    const lines = text.split('\n').flatMap((l) => l.match(/.{1,95}(\s|$)|.{1,95}/g) ?? ['']);
    const stream = `BT /F1 9 Tf 40 800 Td 11 TL ${lines.map((l) => `(${esc(l.trim())}) '`).join(' ')} ET`;
    const contentId = next++;
    const pageId = next++;
    objects[contentId] =
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`;
    pageIds.push(pageId);
  }
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let i = 1; i < objects.length; i++) {
    offsets[i] = Buffer.byteLength(out, 'latin1');
    out += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i++)
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
