// SPDX-License-Identifier: Apache-2.0
// A redaction changes nothing on a page without a mark, whatever the pages share
// (docs/spec/editors/pdf.md, What redaction and Remove metadata take out).
import { unzlibSync } from 'fflate';
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { saveDocument } from '@/app/document/saveDocument';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { getPdfium } from '@/engine/pdfium/module';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPages, importFilePages } from '@/engine/pdfium/pages';
import { applyRedactions, markAreaRedaction } from '@/engine/pdfium/redact';
import { renderPage } from '@/engine/pdfium/render';
import { encryptDocument } from '@/engine/pdfium/security';
import { extractPageText } from '@/engine/pdfium/text';
import { get, readCanonicalPdf } from '@/engine/pdfdoc/compact';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

const TABLES: Record<string, string> = {
  Font: '/F1 10 0 R /F2 11 0 R',
  XObject: '/Fm 12 0 R /Fn 13 0 R /Im 14 0 R',
  Pattern: '/P1 15 0 R',
  ExtGState: '/G1 16 0 R',
  Shading: '/S1 17 0 R',
  // the second colour lies in the table itself, as a string that a protected PDF encrypts
  ColorSpace: '/C1 [/Indexed /DeviceRGB 1 (AAAzCB)]',
  Properties: '/M1 18 0 R',
};
const DRAWING = [
  'BT /F2 18 Tf 20 250 Td (Page) Tj ET /Fm Do q 60 0 0 60 200 200 cm /Im Do Q',
  'q /Pattern cs /P1 scn 20 20 60 60 re f Q q 1 0 0 1 100 20 cm 0 0 60 60 re W n /S1 sh Q',
  'q /G1 gs 0 0 1 rg 180 20 60 60 re f Q /OC /M1 BDC 0 1 0 rg 20 90 40 40 re f EMC',
  'q /C1 cs 1 sc 100 90 40 40 re f Q',
].join(' ');
const PIXELS = 'abcdefghABCDEFGH'.repeat(4);
const picture = streamBody(
  '/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8',
  PIXELS,
);

/** Two pages with one drawing; `shared` is what they have as one object, form 12 names its resources by `form`. */
function twoPages(shared: string, form: string): Uint8Array {
  const table = Object.entries(TABLES)
    .map(([key, entries]) => `/${key} ${key === shared ? '30 0 R' : `<< ${entries} >>`}`)
    .join(' ');
  const contents = (own: number) =>
    ({ Contents: '20 0 R', 'Contents array': '32 0 R' })[shared] ?? `${own} 0 R`;
  const page = (num: number, own: number) => ({
    num,
    body: `<< /Type /Page /Parent 2 0 R /Contents ${contents(own)} ${shared === 'inherited' ? '' : '/Resources 31 0 R'} ${shared === 'Annots' ? '/Annots 33 0 R' : ''} >>`,
  });
  const drawn = (dict: string, data: string) =>
    streamBody(`/Type /XObject /Subtype /Form /BBox [0 0 300 300] ${dict}`, data);
  return buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      {
        num: 2,
        body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 300] /Resources 31 0 R >>',
      },
      page(3, 20),
      page(4, 22),
      { num: 10, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      { num: 11, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>' },
      {
        num: 12,
        body: drawn(
          form,
          'BT /F1 14 Tf 20 150 Td (Outer) Tj ET /Fn Do q 40 0 0 40 200 140 cm /Im Do Q',
        ),
      },
      { num: 13, body: drawn('', 'BT /F1 14 Tf 120 150 Td (Inner) Tj ET') },
      { num: 14, body: picture },
      {
        num: 15,
        body: streamBody(
          '/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 9 9] /XStep 9 /YStep 9 /Resources << >>',
          '1 0 0 rg 0 0 5 5 re f',
        ),
      },
      { num: 16, body: '<< /Type /ExtGState /ca 0.5 >>' },
      {
        num: 17,
        body: '<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 60 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1 >> >>',
      },
      { num: 18, body: '<< /Type /OCG /Name (Layer) >>' },
      { num: 20, body: streamBody('', DRAWING) },
      { num: 21, body: streamBody('', '0 g 250 250 20 20 re f') },
      { num: 22, body: streamBody('', DRAWING) },
      { num: 30, body: `<< ${TABLES[shared] ?? ''} >>` },
      { num: 31, body: `<< ${table} >>` },
      { num: 32, body: '[20 0 R 21 0 R]' },
      { num: 33, body: '[]' },
    ],
    1,
  );
}

const pixels = (doc: PdfDocument, page: number) =>
  Buffer.from(renderPage(doc, page, { scale: 1 }).data).toString('latin1');

/** How many streams still hold every pixel of the picture. */
function unredacted(doc: PdfDocument): number {
  const pdf = readCanonicalPdf(doc.saveWithoutSecurity());
  return pdf.numbers.filter((num) => {
    const { value, stream } = pdf.object(num);
    if (!stream) return false;
    const data = get(value, 'Filter') ? unzlibSync(stream) : stream;
    return toLatin1(data).includes(PIXELS);
  }).length;
}

const PICTURE = { left: 210, bottom: 210, right: 230, top: 230 };
const NESTED = { left: 210, bottom: 150, right: 220, top: 160 };

it.each([
  ['', PICTURE, ''],
  [' in a form', NESTED, ''],
  [' of a protected PDF', PICTURE, 'owner'],
  [' in a form of a protected PDF', NESTED, 'owner'],
])(
  'a redaction blanks a picture that pages share only on the marked page%s',
  async (_kind, mark, password) => {
    let doc = await PdfDocument.open(twoPages('XObject', ''));
    const whole = pixels(doc, 1);
    if (password) encryptDocument(doc, { userPassword: 'user', ownerPassword: password });
    let bytes = doc.save();
    doc.dispose();
    const redact = async (page: number) => {
      doc = await PdfDocument.open(bytes, password);
      markAreaRedaction(doc, page, mark);
      await applyRedactions(doc);
      bytes = doc.save();
      doc.dispose();
      doc = await PdfDocument.open(bytes, password);
      const looks = [pixels(doc, 0), pixels(doc, 1)];
      const originals = unredacted(doc);
      doc.dispose();
      return { looks, originals };
    };
    const first = await redact(0);
    expect(first.looks[0] === whole).toBe(false);
    expect(first.looks[1] === whole).toBe(true);
    expect(first.originals).toBe(1);
    // and the original goes with the last page that used it
    const second = await redact(1);
    expect(second.looks[0] === first.looks[0]).toBe(true);
    expect(second.looks[1] === first.looks[0]).toBe(true);
    expect(second.originals).toBe(0);
  },
);

it('two marked pages each lose only what lies under their own mark of a shared picture', async () => {
  let doc = await PdfDocument.open(twoPages('XObject', ''));
  markAreaRedaction(doc, 0, PICTURE);
  markAreaRedaction(doc, 1, { ...PICTURE, left: 240, right: 250 });
  await applyRedactions(doc);
  const bytes = doc.save();
  doc.dispose();
  doc = await PdfDocument.open(bytes);
  expect(unredacted(doc)).toBe(0);
  const at = (page: number, x: number) => {
    const { data, width } = renderPage(doc, page, { scale: 1 });
    return data[((300 - 220) * width + x) * 4];
  };
  expect([at(0, 220), at(1, 245)]).toEqual([0, 0]);
  expect(at(0, 245)).toBeGreaterThan(50);
  expect(at(1, 220)).toBeGreaterThan(50);
  doc.dispose();
});

const TEXT = { left: 15, bottom: 145, right: 60, top: 165 };

it.each<[string, string]>([
  ...[...Object.keys(TABLES), 'inherited', 'Contents', 'Contents array'].map(
    (shared): [string, string] => [shared, ''],
  ),
  ['ColorSpace', 'owner'],
])('a redaction changes nothing on another page: shared %s%s', async (shared, password) => {
  for (const form of ['', '/Resources 31 0 R'])
    for (const mark of [TEXT, { left: 0, bottom: 0, right: 100, top: 300 }]) {
      let doc = await PdfDocument.open(twoPages(shared, form));
      const before = pixels(doc, 1);
      if (password) encryptDocument(doc, { userPassword: 'user', ownerPassword: password });
      markAreaRedaction(doc, 0, mark);
      const marked = doc.save();
      doc.dispose();
      doc = await PdfDocument.open(marked, password);
      const first = pixels(doc, 0);
      expect((await applyRedactions(doc)).pages).toHaveLength(1);
      const saved = doc.save();
      doc.dispose();
      doc = await PdfDocument.open(saved, password);
      expect(pixels(doc, 1) === before).toBe(true);
      expect(pixels(doc, 0) === first).toBe(false);
      doc.dispose();
    }
});

it('a mark in a list of annotations that two pages share is applied on both, as both show it', async () => {
  let doc = await PdfDocument.open(twoPages('Annots', ''));
  const before = pixels(doc, 1);
  markAreaRedaction(doc, 0, TEXT);
  const marked = doc.save();
  doc.dispose();
  doc = await PdfDocument.open(marked);
  expect((await applyRedactions(doc)).pages).toEqual([0, 1]);
  expect(pixels(doc, 1) === before).toBe(false);
  expect(extractPageText(doc, 0)).not.toContain('Outer');
  expect(extractPageText(doc, 1)).toBe(extractPageText(doc, 0));
  doc.dispose();
});

/** Two pages that inherit one table, whose picture `key` only the second one draws. */
function onlyOnSecond(key: string, second: string, annots = ''): Uint8Array {
  const page = (num: number, own: string) => ({
    num,
    body: `<< /Type /Page /Parent 2 0 R /Contents ${num + 2} 0 R ${own} >>`,
  });
  return buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      {
        num: 2,
        body: `<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 300] /Resources << /Font << /F1 7 0 R >> /XObject << ${key} 8 0 R >> >> >>`,
      },
      page(3, ''),
      page(4, annots),
      { num: 5, body: streamBody('', 'BT /F1 14 Tf 20 150 Td (Outer) Tj ET') },
      { num: 6, body: streamBody('', annots ? '' : second) },
      { num: 7, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      { num: 8, body: picture },
      {
        num: 9,
        body: '<< /Type /Annot /Subtype /Stamp /F 4 /Rect [0 0 300 300] /AP << /N 10 0 R >> >>',
      },
      {
        num: 10,
        body: streamBody('/Type /XObject /Subtype /Form /BBox [0 0 300 300]', second),
      },
    ],
    1,
  );
}

const place = (key: string, then = ' Do') => `q 60 0 0 60 200 200 cm ${key}${then} Q`;
const RAW = `/${Buffer.from('图标').toString('latin1')}`; // its UTF-8 holds the byte A0

it.each([
  ['a name in raw UTF-8', RAW, place(RAW), ''],
  ['a NUL after the name', '/Im', place('/Im', '\0Do'), ''],
  ['a stamp without resources', '/Im', place('/Im'), '/Annots [9 0 R]'],
])('a redaction keeps what another page draws by %s', async (_kind, key, second, annots) => {
  let doc = await PdfDocument.open(onlyOnSecond(key, second, annots));
  const before = pixels(doc, 1);
  markAreaRedaction(doc, 0, TEXT);
  await applyRedactions(doc);
  const saved = doc.save();
  doc.dispose();
  doc = await PdfDocument.open(saved);
  expect(new Set(before).size).toBeGreaterThan(2);
  expect(pixels(doc, 1) === before).toBe(true);
  doc.dispose();
});

it('pages taken out of a file or into another leave the pictures of the other pages behind', async () => {
  const image = (data: string) =>
    streamBody(
      '/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8',
      data,
    );
  const SECRET = 'secretsecret1234'.repeat(4);
  const page = (num: number, own: number) => ({
    num,
    body: `<< /Type /Page /Parent 2 0 R /Contents ${own} 0 R /Resources 7 0 R >>`,
  });
  const source = buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 300] >>' },
      page(3, 5),
      page(4, 6),
      { num: 5, body: streamBody('', 'q 60 0 0 60 20 20 cm /Im1 Do Q') },
      { num: 6, body: streamBody('', 'q 60 0 0 60 20 20 cm /Im2 Do Q') },
      { num: 7, body: '<< /XObject << /Im1 8 0 R /Im2 9 0 R >> >>' },
      { num: 8, body: picture },
      { num: 9, body: image(SECRET) },
    ],
    1,
  );
  const streams = async (bytes: Uint8Array) => {
    const pdf = (await RawPdf.parse(bytes))!;
    const data = [];
    for (let i = 1; i <= pdf.highestObjectNumber; i++) {
      const stream = await pdf.streamData(i);
      if (stream) data.push(toLatin1(stream));
    }
    return data.join();
  };
  const { id } = await createSelfSignedId({ name: 'Insert', password: 'test', days: 1 });
  const original = await signDocument(twoPages('', ''), { id, pageIndex: 0 });
  const signed = await PdfDocument.open(original);
  const doc = await PdfDocument.open(source);
  const other = await PdfDocument.open(twoPages('', ''));
  const made = PdfDocument.empty(await getPdfium());
  try {
    const taken = await streams(await extractPages(doc, [0]));
    expect(taken).toContain(PIXELS);
    expect(taken).not.toContain(SECRET);
    expect(await streams(await extractPages(doc, [0, 1]))).toContain(SECRET);
    await importFilePages(other, source, 1, [0]);
    expect(await streams(other.save())).not.toContain(SECRET);
    await importFilePages(made, source, 0, [0]);
    expect(await streams(made.save())).not.toContain(SECRET);
    await importFilePages(signed, source, 1, [0]);
    const saved = saveDocument(signed);
    expect(Buffer.from(saved.subarray(0, original.length)).equals(original)).toBe(true);
    const back = await PdfDocument.open(saved);
    expect(verifySignatures(back, saved)[0]!.intact).toBe(true);
    expect(pixels(back, 1)).toBe(pixels(doc, 0));
    back.dispose();
    expect(await streams(saved)).not.toContain(SECRET);
  } finally {
    doc.dispose();
    other.dispose();
    made.dispose();
    signed.dispose();
  }
});

it('a page taken out of a file keeps the window of its note', async () => {
  // PDFium leaves the source's number in the window's /Parent: here that is the window itself
  const doc = await PdfDocument.open(
    buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 300] >>' },
        { num: 3, body: '<< /Type /Page /Parent 2 0 R /Annots [6 0 R 5 0 R] >>' },
        { num: 4, body: '<< /Type /Page /Parent 2 0 R >>' },
        {
          num: 5,
          body: '<< /Type /Annot /Subtype /Popup /Rect [40 10 140 80] /Open true /Parent 6 0 R >>',
        },
        {
          num: 6,
          body: '<< /Type /Annot /Subtype /Text /Rect [10 10 30 30] /Contents (Note) /Popup 5 0 R >>',
        },
      ],
      1,
    ),
  );
  try {
    const pdf = readCanonicalPdf(await extractPages(doc, [0]));
    const found = (type: string) =>
      pdf.numbers.find((num) => {
        const value = get(pdf.object(num).value, 'Subtype');
        return value?.kind === 'atom' && value.raw === type;
      })!;
    const window = pdf.object(found('/Popup')).value;
    expect(get(window, 'Open')).toMatchObject({ raw: 'true' });
    expect(get(window, 'Parent')).toMatchObject({ num: found('/Text') });
  } finally {
    doc.dispose();
  }
});
