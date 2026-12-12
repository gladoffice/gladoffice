// SPDX-License-Identifier: Apache-2.0
// The scanned-page check Convert and the command line share (pdf-office-ocr.md,
// docs/spec/pdf-agent.md, OCR without the app): a scan wrapped in a form XObject counts.
import { expect, it } from 'vitest';
import { pdfHasScannedPages } from '@/headless/convert';

/** a one-page PDF whose content draws the picture through a form XObject */
function scanInForm(): Uint8Array {
  const pixels = '\x00\xff\xff\x00';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Scan 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length 9 >>\nstream\n/Scan Do\n\nendstream',
    '<< /Type /XObject /Subtype /Form /BBox [0 0 200 200] /Resources << /XObject << /Im 6 0 R >> >> /Length 26 >>\nstream\n200 0 0 200 0 0 cm /Im Do\n\nendstream',
    `<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 4 >>\nstream\n${pixels}\nendstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(body, (c) => c.charCodeAt(0));
}

it('a picture inside a form XObject makes a page without text a scan', async () => {
  expect(await pdfHasScannedPages(scanInForm())).toBe(true);
});
