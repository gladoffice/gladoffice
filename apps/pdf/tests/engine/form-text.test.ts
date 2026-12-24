// SPDX-License-Identifier: Apache-2.0
// What a filled field shows (docs/spec/editors/pdf.md, Text in any script; pdf-form-filling.md).
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { loadFontPackage, serveOwnOrigin } from './helpers/ownOrigin';
import { EmbeddedText, prepareText } from '@/engine/fonts/embedded-text';
import { resetFallbackFonts } from '@/engine/fonts/fallback';
import { appearanceText } from '@/engine/sign/appearance';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  allFields,
  flattenForms,
  readFields,
  setFieldValue,
  updateField,
} from '@/engine/pdfium/forms';
import { readUtf16 } from '@/engine/pdfium/memory';
import { extractPageText } from '@/engine/pdfium/text';
import { exportXfdf, importXfdf } from '@/engine/forms/xfdf';
import { drawUndrawnText } from '@/engine/pdfium/undrawn-text';
import { applyPdfOps } from '@/headless/apply';
import { pdfPagePixels } from '@/headless/convert';
import { configureFonts } from '@/web/fonts';
import { buildClassicPdf } from './text/pdfFixtures';

const widget = (rect: string, more: string) =>
  `<< /Type /Annot /Subtype /Widget /F 4 /Rect [${rect}] /MK << /BC [0 0 0] >> ${more} >>`;

/** Two pages; the field Name is on both, as a form that repeats the tenant's name. */
function form(fields: string[] = []): Uint8Array {
  const numbers = fields.map((_, i) => `${30 + i} 0 R`).join(' ');
  return buildClassicPdf(
    [
      {
        num: 1,
        body: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R ${numbers}] /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv 9 0 R >> >> >> >>`,
      },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>' },
      {
        num: 3,
        body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [21 0 R ${numbers}] >>`,
      },
      { num: 4, body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Annots [22 0 R] >>' },
      {
        num: 9,
        body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      },
      { num: 20, body: '<< /FT /Tx /T (Name) /DA (/Helv 12 Tf 0 g) /Kids [21 0 R 22 0 R] >>' },
      { num: 21, body: widget('50 740 300 760', '/Parent 20 0 R') },
      { num: 22, body: widget('50 640 300 660', '/Parent 20 0 R') },
      ...fields.map((body, i) => ({ num: 30 + i, body })),
    ],
    1,
  );
}

function appearance(doc: PdfDocument, page: number, index: number): string {
  const { m } = doc;
  const annot = m.FPDFPage_GetAnnot(doc.page(page), index);
  try {
    return readUtf16(m, (buf, len) => m.FPDFAnnot_GetAP(annot, 0, buf, len));
  } finally {
    m.FPDFPage_CloseAnnot(annot);
  }
}

it('a field shown on two pages shows the typed value on both', async () => {
  const doc = await PdfDocument.open(form());
  // the pages are open and drawn before anything is typed
  expect(allFields(doc).map((f) => f.field.name)).toEqual(['Name', 'Name']);
  setFieldValue(doc, 0, 0, 'Jane Doe');
  expect([appearance(doc, 0, 0), appearance(doc, 1, 0)]).toEqual([
    expect.stringContaining('(Jane Doe)'),
    expect.stringContaining('(Jane Doe)'),
  ]);
  doc.dispose();
});

const textField = (rect: string, more = '/DA (/Helv 12 Tf 0 g)') =>
  widget(rect, `/FT /Tx /T (F) ${more}`);

/** Field F filled as the CLI and the MCP server fill it; F is the second widget of page 1. */
async function fill(field: string, value: string | string[]) {
  const ops = [{ op: 'pdf_fields_set', page: 1, fieldIndex: 1, name: 'F', value }];
  return applyPdfOps(form([field]), ops, { readFile: readFileSync });
}

async function filled(field: string, value: string | string[]): Promise<Uint8Array> {
  const result = await fill(field, value);
  if (!result.ok) throw new Error(JSON.stringify(result.failure));
  const doc = await PdfDocument.open(result.bytes!);
  // stored as it was typed
  expect(readFields(doc, 0)[1]!.value).toBe([value].flat().join());
  doc.dispose();
  return result.bytes!;
}

/** The letters the page shows once the form is part of it, without spaces, sorted. */
async function shown(bytes: Uint8Array): Promise<string> {
  const doc = await PdfDocument.open(bytes);
  await flattenForms(doc);
  const flat = await PdfDocument.open(doc.save());
  const text = extractPageText(flat, 0);
  doc.dispose();
  flat.dispose();
  return letters(text);
}
const letters = (text: string) => [...text.replace(/\s/g, '')].sort().join('');

/** The columns with ink between two heights of page 1, in points. */
async function ink(bytes: Uint8Array, bottom: number, top: number): Promise<number[]> {
  const out = new Set<number>();
  await pdfPagePixels(bytes, 72, (page) => {
    if (page.pageIndex) return;
    for (let y = 842 - top; y < 842 - bottom; y++)
      for (let x = 55; x < 295; x++)
        if (
          Math.min(...page.rgba.subarray((y * page.width + x) * 4, (y * page.width + x) * 4 + 3)) <
          128
        )
          out.add(x);
  });
  return [...out].sort((a, b) => a - b);
}

describe('text the font of a field lacks', { timeout: 60_000 }, () => {
  beforeAll(loadFontPackage, 120_000);
  beforeEach(() => {
    serveOwnOrigin();
    configureFonts(undefined, 'http://localhost/');
    resetFallbackFonts();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['Japanese', '山田太郎 Tanaka'],
    ['Polish and Cyrillic', 'Łukasz Żółć Привет'],
    ['Arabic', 'محمد بن سلمان 12'],
    ['Hebrew', 'שלום עולם'],
    ['Thai', 'กรุงเทพ'],
    ['Korean', '홍길동 서울'],
  ])('a %s value shows in a text field', async (_, value) => {
    expect(await shown(await filled(textField('50 700 300 720'), value))).toBe(letters(value));
  });

  it('joined letters take their shapes and right-to-left text runs from the right', async () => {
    await prepareText('محمد');
    const line = new EmbeddedText().line('محمد').show('12');
    // the two meems differ: one starts the word, one is inside it
    expect(new Set(line.match(/<\w{4}>/g)).size).toBe(4);
    // a visible signature draws a name the same way
    let next = 10;
    const signed = await appearanceText(['محمد'], '12', 9, () => next++);
    expect(signed.lines).toEqual([line]);
  });

  it('long text wraps in a multi-line field, and an automatic size fits the box', async () => {
    const value = '日本国東京都千代田区'.repeat(4);
    const rect = '50 640 200 700';
    const bytes = await filled(textField(rect, '/Ff 4096 /DA (/Helv 12 Tf 0 g)'), value);
    expect(await shown(bytes)).toBe(letters(value));
    // 14 points a line: the text goes on in the second, third and fourth
    for (const line of [1, 2, 3])
      expect((await ink(bytes, 700 - 14 * (line + 1), 700 - 14 * line)).length).toBeGreaterThan(9);
    const small = await filled(
      textField('50 700 110 720', '/DA (/Helv 0 Tf 0 g)'),
      '山田太郎山田太郎',
    );
    expect(await shown(small)).toBe(letters('山田太郎山田太郎'));
    // eight letters of 6 points, as 8 is too wide
    expect(await ink(small, 702, 718)).not.toContain(105);
  });

  it('alignment and comb cells are those of the field', async () => {
    const at = async (more: string, value: string) =>
      ink(await filled(textField('50 700 300 720', more), value), 702, 718);
    const right = await at('/Q 2 /DA (/Helv 12 Tf 0 g)', '山田');
    expect(right[0]).toBeGreaterThan(270);
    const centre = await at('/Q 1 /DA (/Helv 12 Tf 0 g)', '山田');
    expect(centre[0]! + centre.at(-1)!).toBeGreaterThan(345);
    expect(centre[0]! + centre.at(-1)!).toBeLessThan(355);
    const comb = await at('/Ff 16777216 /MaxLen 10 /DA (/Helv 12 Tf 0 g)', '山田太郎');
    expect([...new Set(comb.map((x) => Math.floor((x - 50) / 25)))]).toEqual([0, 1, 2, 3]);
  });

  it('a list box and a drop-down show choices in any script', async () => {
    const options = '/Opt [(Paris) <FEFF67714EAC>] /DA (/Helv 12 Tf 0 g)';
    const list = widget('50 640 200 700', `/FT /Ch /T (F) ${options}`);
    expect(await shown(await filled(list, ['東京']))).toBe(letters('Paris東京'));
    const combo = widget('50 700 200 720', `/FT /Ch /Ff 131072 /T (F) ${options}`);
    expect(await shown(await filled(combo, '東京'))).toBe('京東');
  });

  it('a text box shows text in any script', async () => {
    const op = {
      op: 'pdf_textbox_add',
      page: 1,
      rect: { left: 72, bottom: 500, right: 330, top: 600 },
      text: 'שלום 山田 Łódź',
    };
    const result = await applyPdfOps(form(), [op], { readFile: readFileSync });
    expect(result.ok && (await ink(result.bytes!, 560, 598)).length).toBeGreaterThan(40);
  });

  it('a character no font has is refused by name, and shows as ? when the file already had it', async () => {
    const result = await fill(textField('50 700 300 720'), 'Zoë 😀');
    expect(result).toMatchObject({
      ok: false,
      failure: { error: 'The text could not render these characters: 😀.' },
    });
    const old = textField('50 700 300 720', '/DA (/Helv 12 Tf 0 g) /V <FEFF00610062D83DDE00>');
    const doc = await PdfDocument.open(form([old]));
    updateField(doc, 0, 1, { fontSize: 10 });
    await drawUndrawnText(doc);
    expect(await shown(doc.save())).toBe('?ab');
    doc.dispose();
  });

  it('without a connection the fill fails with a message, not with an empty field', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('offline');
    });
    for (const value of ['Łódź', 'محمد']) {
      const doc = await PdfDocument.open(form([textField('50 700 300 720')]));
      setFieldValue(doc, 0, 1, value);
      await expect(drawUndrawnText(doc)).rejects.toMatchObject({ reason: 'download' });
      doc.dispose();
    }
  });
});

it('a drop-down stores the export value of its choice and shows the label', async () => {
  const countries = '/Opt [[(DE) (Germany)] [(FR) (France)]] /DA (/Helv 12 Tf 0 g)';
  const combo = (flags: number, more = '') =>
    form([widget('50 700 200 720', `/FT /Ch /Ff ${flags} /T (F) ${countries} ${more}`)]);
  const doc = await PdfDocument.open(combo(131072));
  const expectFrance = (of: PdfDocument) => {
    expect(readFields(of, 0)[1]).toMatchObject({ value: 'France', exportValue: 'FR' });
    expect(appearance(of, 0, 1)).toContain('(France) Tj');
    expect(exportXfdf(of)).toContain('<value>FR</value>');
  };
  setFieldValue(doc, 0, 1, 'France');
  expectFrance(doc);
  const saved = await PdfDocument.open(doc.save());
  expectFrance(saved);
  // a changed look keeps the stored value
  updateField(saved, 0, 1, { fontSize: 10 });
  expectFrance(saved);
  setFieldValue(saved, 0, 1, 'Germany');
  expect(exportXfdf(saved)).toContain('<value>DE</value>');
  importXfdf(saved, exportXfdf(doc));
  expectFrance(saved);
  doc.dispose();
  saved.dispose();

  // one that allows typing keeps text that is no choice
  const editable = await PdfDocument.open(combo(393216, '/V (DE)'));
  expect(readFields(editable, 0)[1]!.value).toBe('Germany');
  setFieldValue(editable, 0, 1, 'Spain');
  expect(readFields(editable, 0)[1]!.value).toBe('Spain');
  expect(exportXfdf(editable)).toContain('<value>Spain</value>');
  editable.dispose();
});
