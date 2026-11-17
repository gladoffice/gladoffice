// SPDX-License-Identifier: Apache-2.0
// A document's own non-embedded base-14 text (/BaseFont /Helvetica, no font file) reads back
// as that base-14 family, not as PDFium's substitute face ("Chrom Sans OTF"), so the Edit
// tab's Bold and Italic can switch it to its standard variants.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import '../helpers/pdfium';
import { openForEditing, readPage } from '@/engine/text/session';
import { setFallbackFontSource } from '@/engine/text/config';
import { familyOf, flipBold, flipItalic } from '@/engine/text/util/fontFamily';
import { buildClassicPdf, streamBody } from './pdfFixtures';

beforeAll(() => {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
});

function base14Pdf(baseFont: string): Uint8Array {
  return buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      {
        num: 3,
        body:
          '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
          '/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
      },
      { num: 4, body: streamBody('', 'BT /F1 12 Tf 72 700 Td (Hello) Tj ET') },
      { num: 5, body: `<< /Type /Font /Subtype /Type1 /BaseFont /${baseFont} >>` },
    ],
    1,
  );
}

async function firstRunFamily(baseFont: string): Promise<string> {
  const session = await openForEditing(base14Pdf(baseFont));
  readPage(session.store, 0);
  const run = session.store.getState().pages[0]!.runs[0]!;
  return familyOf(run.fontId);
}

describe('non-embedded base-14 fonts', () => {
  it('a non-embedded Helvetica run reads as Helvetica, so Bold and Italic are available', async () => {
    const family = await firstRunFamily('Helvetica');
    expect(family).toBe('Helvetica');
    expect(flipBold(family, true)).toBe('Helvetica-Bold');
    expect(flipItalic(family, true)).toBe('Helvetica-Oblique');
  });

  it('a non-embedded Times-Bold run reads as Times-Bold, so Bold can be turned off', async () => {
    const family = await firstRunFamily('Times-Bold');
    expect(family).toBe('Times-Bold');
    expect(flipBold(family, false)).toBe('Times-Roman');
  });
});
