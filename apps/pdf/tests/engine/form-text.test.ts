// SPDX-License-Identifier: Apache-2.0
// What a filled field shows (docs/spec/editors/pdf.md, Text in any script; pdf-form-filling.md).
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import './helpers/pdfium';
import { loadFontPackage, serveOwnOrigin } from './helpers/ownOrigin';
import { EmbeddedText, prepareText } from '@/engine/fonts/embedded-text';
import { resetFallbackFonts } from '@/engine/fonts/fallback';
import { appearanceText } from '@/engine/sign/appearance';
import { get, readCanonicalPdf } from '@/engine/pdfdoc/compact';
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
import { formattedValue } from '@/engine/forms/number-format';
import { runCalculations } from '@/engine/forms/scripts';
import { exportXfdf, importXfdf } from '@/engine/forms/xfdf';
import { drawUndrawnText } from '@/engine/pdfium/undrawn-text';
import { applyPdfOps } from '@/headless/apply';
import { pdfPagePixels } from '@/headless/convert';
import type { RevisionObject } from '@/engine/text/pdfdoc/revision';
import { configureFonts } from '@/web/fonts';
import { buildClassicPdf } from './text/pdfFixtures';

const widget = (rect: string, more: string) =>
  `<< /Type /Annot /Subtype /Widget /F 4 /Rect [${rect}] /MK << /BC [0 0 0] >> ${more} >>`;

/** Two pages; the field Name is on both, as a form that repeats the tenant's name. */
function form(
  fields: string[] = [],
  acro = '',
  fonts = '',
  objects: { num: number; body: string }[] = [],
): Uint8Array {
  const numbers = fields.map((_, i) => `${30 + i} 0 R`).join(' ');
  return buildClassicPdf(
    [
      {
        num: 1,
        body: `<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [20 0 R ${numbers}] ${acro} /DA (/Helv 0 Tf 0 g) /DR << /Font << /Helv 9 0 R ${fonts} >> >> >> >>`,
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
      ...objects,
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
const letters = (text: string) => [...text.replace(/[\s\u200d]/g, '')].sort().join('');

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
    ['Thai (with its currency)', '฿ 500 บาท'],
    ['Korean', '홍길동 서울'],
    ['Arabic (with its comma)', 'محمد، علي'],
    ['symbol', '10 ㎡ → ①'],
    ['rare Han', '𠮷野家'],
    ['pasted (with a tab)', 'Łódź\tulica'],
  ])('a %s value shows in a text field', async (_, value) => {
    expect(await shown(await filled(textField('50 700 300 720'), value))).toBe(letters(value));
  });

  it('a syllable typed as separate Korean letters shows whole', async () => {
    const value = '한글';
    expect(await shown(await filled(textField('50 700 300 720'), value.normalize('NFD')))).toBe(
      letters(value),
    );
  });

  it('a field whose own font is a subset shows the characters outside it', async () => {
    const cmap =
      'begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfchar <0001> <5C71> <0002> <7530> endbfchar endcmap';
    const bytes = form([textField('50 700 300 720', '/DA (/J 12 Tf 0 g)')], '', '/J 40 0 R', [
      {
        num: 40,
        body: '<< /Type /Font /Subtype /Type0 /BaseFont /Jp /Encoding /Identity-H /DescendantFonts [41 0 R] /ToUnicode 43 0 R >>',
      },
      {
        num: 41,
        body: '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Jp /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 /FontDescriptor 42 0 R >>',
      },
      {
        num: 42,
        body: '<< /Type /FontDescriptor /FontName /Jp /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 >>',
      },
      { num: 43, body: `<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream` },
    ]);
    const doc = await PdfDocument.open(bytes);
    setFieldValue(doc, 0, 1, '山田');
    expect(doc.undrawnText.size).toBe(0);
    setFieldValue(doc, 0, 1, '山田太郎');
    await drawUndrawnText(doc);
    expect(await shown(doc.save())).toBe(letters('山田太郎'));
    doc.dispose();
  });

  it('a fallback fill draws the drop-down and leaves an undrawn tick to the reader', async () => {
    const source = form(
      [
        textField('50 700 300 720'),
        widget('50 600 70 620', '/FT /Btn /T (Tick) /V /Yes /AS /N /AP << /N 40 0 R >>'),
        widget(
          '50 500 82 516',
          '/FT /Ch /T (Choice) /Ff 131072 /Opt [(DDDDDDD)] /V (DDDDDDD) /DA (/Helv 12 Tf 0 g)',
        ),
      ],
      '/NeedAppearances true',
      '',
      [
        {
          num: 40,
          body: '<< /Type /XObject /Subtype /Form /BBox [0 0 20 20] /Length 0 >>\nstream\n\nendstream',
        },
      ],
    );
    const result = await applyPdfOps(
      source,
      [{ op: 'pdf_fields_set', page: 1, fieldIndex: 1, name: 'F', value: '王小明' }],
      { readFile: readFileSync },
    );
    if (!result.ok) throw Error(result.failure.error);
    const saved = await PdfDocument.open(result.bytes!);
    expect(
      readFields(saved, 0)
        .slice(1)
        .map((f) => f.value),
    ).toEqual(['王小明', 'Yes', 'DDDDDDD']);
    const pdf = readCanonicalPdf(result.bytes!);
    expect(get(pdf.object(31).value, 'AP')).toBeUndefined();
    expect(get(pdf.object(32).value, 'AP')).toBeDefined();
    saved.dispose();
  });

  it('a ticked box with one drawing for every state can be cleared', async () => {
    const body =
      '<< /Type /XObject /Subtype /Form /BBox [0 0 20 20] /Length 14 >>\nstream\n0 0 20 20 re f\nendstream';
    const source = form(
      [widget('50 600 70 620', '/FT /Btn /T (Tick) /V /Yes /AS /N /AP << /N 40 0 R >>')],
      '',
      '',
      [{ num: 40, body }],
    );
    const result = await applyPdfOps(
      source,
      [{ op: 'pdf_fields_set', page: 1, fieldIndex: 1, name: 'Tick', value: false }],
      { readFile: readFileSync },
    );
    if (!result.ok) throw Error(result.failure.error);
    const box = readCanonicalPdf(result.bytes!).object(30).value;
    expect([get(box, 'V'), get(box, 'AS')]).toMatchObject([{ raw: '/Off' }, { raw: '/Off' }]);
  });

  it('a form that has readers draw its fields again keeps the text drawn here', async () => {
    const outdated = widget(
      '50 600 300 620',
      '/FT /Tx /T (G) /DA (/Helv 12 Tf 0 g) /V (Paris) /AP << /N 40 0 R >>',
    );
    const empty =
      '<< /Type /XObject /Subtype /Form /BBox [0 0 250 20] /Length 0 >>\nstream\n\nendstream';
    const source = form([textField('50 700 300 720'), outdated], '/NeedAppearances true', '', [
      { num: 40, body: empty },
    ]);
    const doc = await PdfDocument.open(source);
    setFieldValue(doc, 0, 1, '山田太郎');
    await drawUndrawnText(doc);
    const signed = doc.save({ incremental: true });
    expect(signed.subarray(0, source.length)).toEqual(source);
    const again = { op: 'pdf_fields_set', page: 1, fieldIndex: 0, name: 'Name', value: 'Jane' };
    const later = await applyPdfOps(doc.save(), [again], { readFile: readFileSync });
    doc.dispose();
    for (const bytes of [signed, later.ok ? later.bytes! : source]) {
      expect((await ink(bytes, 702, 718)).length).toBeGreaterThan(30);
      // the value the file had only asked readers to draw
      expect((await ink(bytes, 602, 618)).length).toBeGreaterThan(10);
    }
  });

  it('the length limit of a field does not cut its formatted number', async () => {
    const amount = (name: string, more: string) =>
      widget(
        '50 600 300 620',
        `${name} /DA (/Helv 12 Tf 0 g) /V (12345) ${more} /AA << /F << /S /JavaScript /JS (AFNumber_Format\\(2, 0, 0, 0, "", true\\);) >> >>`,
      );
    const source = form(
      [
        textField('50 700 300 720'),
        amount('/FT /Tx /T (A)', '/MaxLen 5'),
        // a comb has a cell for each typed character
        amount('/FT /Tx /T (B)', '/MaxLen 5 /Ff 16777216'),
        // the limit of its parent, which PDFium does not tell
        amount('/Parent 40 0 R', ''),
      ],
      '/NeedAppearances true',
      '',
      [{ num: 40, body: '<< /FT /Tx /T (C) /V (12345) /MaxLen 5 /Kids [33 0 R] >>' }],
    );
    const op = { op: 'pdf_fields_set', page: 1, fieldIndex: 1, name: 'F', value: '山田太郎' };
    const result = await applyPdfOps(source, [op], { readFile: readFileSync });
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    const doc = await PdfDocument.open(result.bytes!);
    const drawn = [2, 3, 4].map((index) =>
      [...appearance(doc, 0, index).matchAll(/\((.*)\) Tj/g)].map((match) => match[1]).join(''),
    );
    expect(drawn).toEqual(['12,345.00', '12345', '12345']);
    expect(readFields(doc, 0)[2]).toMatchObject({ value: '12345', maxLen: 5 });
    doc.dispose();
  });

  const field = (rect: string, name: string, value: string, script: string) =>
    widget(
      rect,
      `/FT /Tx /T (${name}) /DA (/Helv 12 Tf 0 g) /V (${value}) /AA << /F << /S /JavaScript /JS (${script}) >> >>`,
    );

  it('a month and year field shows an ISO date as month and year', async () => {
    const doc = await PdfDocument.open(
      form([field('50 500 300 520', 'Day', '', 'AFDate_Format(3)')]),
    );
    setFieldValue(doc, 0, 1, '2026-01-03');
    expect(appearance(doc, 0, 1)).toContain('(01/26)');
    expect(readFields(doc, 0)[1]!.value).toBe('2026-01-03');
    doc.dispose();
  });

  it('a fill shows Acrobat formats and literal text around the stored value', async () => {
    const doc = await PdfDocument.open(
      form([
        field('50 600 300 620', 'Price', '', "AFNumber_Format(2, 0, 0, 0, '$', 1)"),
        field('50 550 300 570', 'Rate', '', 'AFPercent_Format(1, 0, true)'),
        field('50 500 300 520', 'Day', '', 'AFDate_Format(10)'),
        field('50 450 300 470', 'Start', '', 'AFTime_Format(1)'),
        field('50 400 300 420', 'End', '', 'AFTime_FormatEx("HH:MM:ss")'),
        field('50 350 300 370', 'Weight', '', `event.value = "Net: " + event.value + ' kg';`),
        field('50 300 300 320', 'Length', '', 'event.value += " cm";'),
        field('50 250 300 270', 'Loss', '', 'AFPercent_Format(1, 0, true)'),
      ]),
    );
    const values = ['1234.5', '0.075', '1/3/26', '14:05', '2:30:10 pm', '45', '80', '-0.125'];
    values.forEach((value, i) => setFieldValue(doc, 0, i + 1, value));
    const saved = await PdfDocument.open(doc.save());
    expect(readFields(saved, 0).map((field) => field.value)).toEqual(['', ...values]);
    await flattenForms(saved);
    expect(extractPageText(saved, 0)).toBe(
      '$1,234.50 %7.5 Jan 3, 2026 2:05 pm 14:30:10 Net: 45 kg 80 cm %-12.5',
    );
    saved.dispose();
    doc.dispose();
  });

  it('Flatten bakes in the number and date formats in a form that has readers draw its fields', async () => {
    const fields = [
      field('50 600 300 620', 'A', '1234.5', 'AFNumber_Format\\(2, 0, 0, 0, "$", true\\);'),
      field('50 500 300 520', 'D', '1/3/26', 'AFDate_FormatEx\\("dd-mmm-yyyy"\\);'),
    ];
    const doc = await PdfDocument.open(form(fields, '/NeedAppearances true'));
    await flattenForms(doc);
    expect(extractPageText(doc, 0)).toContain('$1,234.50');
    expect(extractPageText(doc, 0)).toMatch(/01.Mar.2026/);
    doc.dispose();
  });

  it('a form whose fields are all drawn again keeps the number format of the others', async () => {
    const source = form(
      [
        textField('50 700 300 720'),
        field('50 600 300 620', 'A', '1234.5', 'AFNumber_Format\\(2, 0, 0, 0, "$", true\\);'),
        field('50 600 300 620', 'B', '0.075', 'AFPercent_Format\\(1, 0\\);'),
        field('50 600 300 620', 'C', '1234.5', 'custom\\(\\);'),
      ],
      '/NeedAppearances true',
    );
    const op = { op: 'pdf_fields_set', page: 1, fieldIndex: 1, name: 'F', value: '山田太郎' };
    const result = await applyPdfOps(source, [op], { readFile: readFileSync });
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    const doc = await PdfDocument.open(result.bytes!);
    expect([2, 3, 4].map((index) => appearance(doc, 0, index))).toEqual([
      expect.stringContaining('($1,234.50) Tj'),
      expect.stringContaining('(7.5%) Tj'),
      expect.stringContaining('(1234.5) Tj'),
    ]);
    expect(readFields(doc, 0).map((field) => field.value)).toEqual([
      '',
      '山田太郎',
      '1234.5',
      '0.075',
      '1234.5',
    ]);
    doc.dispose();
  });

  it.each([
    ['1234567.891', '2, 0, 0, 0, "", true', '1,234,567.89'],
    ['1234.5', '2, 1, 0, 0, "", true', '1234.50'],
    ['1234.5', '2, 2, 0, 0, " \\u20ac", false', '1.234,50 €'],
    ['1234,5', '2, 3, 0, 0, "", false', '1234,50'],
    ['1234.5', '0, 4, 0, 0, "CHF ", true', "CHF 1'235"],
    ['-1234.5', '2, 0, 0, 0, "$", true', '-$1,234.50'],
    ['-1234.5', '2, 0, 1, 0, "$", true', '-$1,234.50'],
    ['-1234.5', '2, 0, 3, 0, "$", true', '($1,234.50)'],
    // which amount this is, only Acrobat says
    ['1.500', '2, 2, 0, 0, "", true', '1.500'],
    ['about 5', '2, 0, 0, 0, "$", true', 'about 5'],
    ['', '2, 0, 0, 0, "$", true', ''],
  ])('the value %s with AFNumber_Format(%s) shows %s', (value, args, shown) => {
    expect(formattedValue(value, `AFNumber_Format(${args});`)).toBe(shown);
  });

  it.each([
    ['1/3/26', 'AFDate_FormatEx("dd.mm.yyyy")', '01.03.2026'],
    ['1/3/26', "AFDate_FormatEx('mmm d, yyyy');", 'Jan 3, 2026'],
    ['2026-01-03', 'AFDate_FormatEx("m/d/yy");', '1/3/26'],
    ['3.1.1999', 'AFDate_FormatEx("dddd, d mmmm yyyy")', 'Sunday, 3 January 1999'],
    ['03.01.2026', 'AFDate_FormatEx("dd.mm.yyyy")', '03.01.2026'],
    ['1/3/26 14:05', 'AFDate_FormatEx("dd.mm.yyyy HH:MM")', '01.03.2026 14:05'],
    ['1/3/26 2:05 PM', 'AFDate_FormatEx("m/d/yy h:MM tt")', '1/3/26 2:05 pm'],
    ['1/3/26 00:05', 'AFDate_FormatEx("m/d/yy h:MM tt")', '1/3/26 12:05 am'],
    ['1/3/26 25:05', 'AFDate_FormatEx("m/d/yy HH:MM")', '1/3/26 25:05'],
    ['1/3/26 14:05', 'AFDate_FormatEx("dd.mm.yyyy")', '1/3/26 14:05'],
    // no date in this order, a word, a part of a date, and a time only one of the two has
    ['25/12/2026', 'AFDate_FormatEx("mm/dd/yyyy")', '25/12/2026'],
    ['3 Jan 2026', 'AFDate_FormatEx("dd.mm.yyyy")', '3 Jan 2026'],
    ['1/26', 'AFDate_FormatEx("mm/yy")', '1/26'],
    ['1/3/26', 'AFDate_FormatEx("m/d/yy HH:MM")', '1/3/26'],
    ['5551234567', 'AFSpecial_Format(2);', '(555) 123-4567'],
    ['555.1234', 'AFSpecial_Format(2);', '555-1234'],
    ['123456789', 'AFSpecial_Format(1);', '12345-6789'],
    ['02108', 'AFSpecial_Format(0);', '02108'],
    ['123456789', 'AFSpecial_Format(3);', '123-45-6789'],
    ['-12345', 'AFSpecial_Format(0);', '-12345'],
    ['+49 30 1234', 'AFSpecial_Format(2);', '+49 30 1234'],
    ['12', 'AFSpecial_Format(3);', '12'],
  ])('the value %s with %s shows %s', (value, script, shown) => {
    expect(formattedValue(value, script)).toBe(shown);
  });

  it('a field without form resources replaces the drawing of its old value', async () => {
    const original = await PdfDocument.open(form([textField('50 700 300 720')]));
    setFieldValue(original, 0, 1, 'Old');
    const bare = Buffer.from(original.save()).toString('latin1').replace('/DR', '/XR');
    original.dispose();
    const doc = await PdfDocument.open(Buffer.from(bare, 'latin1'));
    setFieldValue(doc, 0, 1, 'New');
    expect(await shown(doc.save())).toBe(letters('New'));
    doc.dispose();
  });

  it('a field whose font the form does not define shows its text in any script', async () => {
    // a form without resources: /DR becomes a key no reader knows
    const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
    const source = text(form([textField('50 700 300 720', '/DA (/Foo 12 Tf 1 0 0 rg)')]));
    const bare = Uint8Array.from(source.replace('/DR', '/XR'), (c) => c.charCodeAt(0));
    for (const value of ['Jane', '山田太郎']) {
      const ops = [{ op: 'pdf_fields_set', page: 1, fieldIndex: 1, name: 'F', value }];
      const result = await applyPdfOps(bare, ops, { readFile: readFileSync });
      if (!result.ok) throw new Error(JSON.stringify(result.failure));
      expect(await shown(result.bytes!)).toBe(letters(value));
      const doc = await PdfDocument.open(result.bytes!);
      expect(readFields(doc, 0)[1]).toMatchObject({
        ...{ value, fontSize: 12, textColor: { r: 255, g: 0, b: 0 } },
      });
      doc.dispose();
    }
  });

  it('a resized check box keeps the font of its tick', async () => {
    const box = widget('50 700 70 720', '/FT /Btn /T (F) /V /Yes /AS /Yes /DA (/ZaDb 0 Tf 0 g)');
    const doc = await PdfDocument.open(form([box]));
    updateField(doc, 0, 1, { rect: { left: 50, bottom: 700, right: 80, top: 730 } });
    expect(new TextDecoder('latin1').decode(doc.save())).toContain('(/ZaDb 0 Tf 0 g)');
    doc.dispose();
  });

  it('a field carries its own characters only, not those of the fields before it', async () => {
    const size = async () => {
      const text = new EmbeddedText();
      text.line('山').show('12');
      let next = 1;
      const objects: RevisionObject[] = [];
      await text.fonts(() => next++, objects);
      return objects.reduce((sum, { body }) => sum + body.length, 0);
    };
    await prepareText('山');
    const alone = await size();
    await prepareText('的一是不了在人有我他这中大来上国个到说们为子和你地出道也时年得就那要下以');
    expect(await size()).toBeLessThan(alone + 400);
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
    const middle = (columns: number[]) => (columns[0]! + columns.at(-1)! + 1) / 2;
    const first = await at('/Ff 16777216 /MaxLen 10 /DA (/Helv 12 Tf 0 g)', '山');
    expect(Math.abs(middle(first) - 62.5)).toBeLessThan(2);
    const narrow = textField('100 700 118 720', '/Q 1 /DA (/Helv 12 Tf 0 g)');
    const inside = (await ink(await filled(narrow, '男'), 702, 718)).filter(
      (x) => x > 101 && x < 116,
    );
    expect(Math.abs(middle(inside) - 109)).toBeLessThan(1);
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
    expect(await fill(textField('50 700 300 720'), 'Łódź')).toMatchObject({
      failure: { error: expect.stringContaining('Connect to the internet') },
    });
  });
});

it('XFDF has the export value of every choice in a list, and fills by it', async () => {
  const list = (more: string) =>
    form([
      widget('50 600 200 700', `/FT /Ch /Ff 2097152 /T (L) /DA (/Helv 12 Tf 0 g) ${more}`),
      widget('50 400 200 500', '/FT /Ch /Ff 2097152 /T (P) /Opt [(x) (y) (z)]'),
    ]);
  const doc = await PdfDocument.open(
    list('/Opt [[(DE) (Germany)] (Spain) [<FEFF67714EAC> (Tokyo)]]'),
  );
  const chosen = (index: number) =>
    readFields(doc, 0)[index]!.options!.flatMap((o) => (o.selected ? [o.label] : []));
  setFieldValue(doc, 0, 1, ['Germany', 'Tokyo']);
  setFieldValue(doc, 0, 2, ['x', 'z']);
  const xml = exportXfdf(doc);
  expect(xml).toMatch(/<value>DE<\/value>\s*<value>東京<\/value>/);
  expect(xml).toMatch(/<value>x<\/value>\s*<value>z<\/value>/);
  setFieldValue(doc, 0, 1, []);
  const none = exportXfdf(doc);
  setFieldValue(doc, 0, 1, ['Spain']);
  importXfdf(doc, xml);
  expect([chosen(1), chosen(2)]).toEqual([
    ['Germany', 'Tokyo'],
    ['x', 'z'],
  ]);
  // a file with the labels, as earlier versions wrote it
  importXfdf(doc, xml.replace('<value>DE<', '<value>Germany<').replace('東京', 'Spain'));
  expect(chosen(1)).toEqual(['Germany', 'Spain']);
  importXfdf(doc, none);
  expect([chosen(1), chosen(2)]).toEqual([[], ['x', 'z']]);
  doc.dispose();
  // "Please choose" stores nothing, and a list without a choice does not take it
  const ask = await PdfDocument.open(list('/Opt [[() (Please choose)] [(DE) (Germany)]]'));
  importXfdf(ask, exportXfdf(ask));
  expect(readFields(ask, 0)[1]!.options!.some((o) => o.selected)).toBe(false);
  ask.dispose();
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

  // an export value that is another choice's label
  const numbers = form([
    widget('50 700 200 720', '/FT /Ch /Ff 131072 /T (F) /Opt [[(0) (1)] [(1) (2)]]'),
    widget('50 660 200 680', '/FT /Tx /T (C) /AA << /C << /S /JavaScript /JS (x) >> >>'),
  ]);
  const counted = await PdfDocument.open(numbers);
  setFieldValue(counted, 0, 1, '2');
  const copy = await PdfDocument.open(numbers);
  importXfdf(copy, exportXfdf(counted));
  expect(readFields(copy, 0)[1]).toMatchObject({ value: '2', exportValue: '1' });
  setFieldValue(copy, 0, 1, '1');
  expect(readFields(copy, 0)[1]).toMatchObject({ value: '1', exportValue: '0' });
  const run = async (writes: Record<string, string>) => {
    const runner = async () => ({ rc: true, value: '', alerts: [], writes });
    await runCalculations(copy, runner);
    return readFields(copy, 0)[1];
  };
  expect(await run({ F: '1' })).toMatchObject({ value: '2', exportValue: '1' });
  counted.dispose();
  copy.dispose();

  // one that allows typing keeps text that is no choice
  const editable = await PdfDocument.open(combo(393216, '/V (DE)'));
  expect(readFields(editable, 0)[1]!.value).toBe('Germany');
  setFieldValue(editable, 0, 1, 'Spain');
  expect(readFields(editable, 0)[1]!.value).toBe('Spain');
  expect(exportXfdf(editable)).toContain('<value>Spain</value>');
  editable.dispose();
});
