// SPDX-License-Identifier: Apache-2.0
// The recognized text of a scan never places a redaction (docs/spec/editors/pdf.md, What
// redaction and Remove metadata take out): a phrase in it is refused, an area takes all of it.
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { addInvisibleText } from '@/engine/ocr/textLayer';
import { PdfDocument } from '@/engine/pdfium/document';
import { renderPage } from '@/engine/pdfium/render';
import { extractPageText, holdsHidden, readLetters } from '@/engine/pdfium/text';
import { applyPdfOps } from '@/headless/apply';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

const SCAN = 'q 300 0 0 300 0 0 cm /Im Do Q';
const words = (mode: number, more = '', size = 16) =>
  `${more} BT ${mode} Tr /F1 ${size} Tf 40 200 Td (Mister Smithson 1984) Tj ET`;
const EMPTY_GLYPHS = `/Type3 /FontBBox [0 0 500 1000] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /g 8 0 R >> /Encoding << /Differences [32 ${'/g '.repeat(95)}] >> /FirstChar 32 /LastChar 126 /Widths [${'500 '.repeat(95)}] /Resources << >> /ToUnicode 9 0 R`;

function page(content: string, font = '/Type1 /BaseFont /Helvetica'): Uint8Array {
  const resources =
    '/Font << /F1 6 0 R /F2 10 0 R >> /ExtGState << /Clear << /ca 0 >> >> /XObject << /Im 5 0 R /Fm 7 0 R /Small 11 0 R >>';
  return buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 300 300] >>' },
      {
        num: 3,
        body: `<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << ${resources} >> >>`,
      },
      { num: 4, body: streamBody('', content) },
      {
        num: 5,
        body: streamBody(
          '/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8',
          '\xc0',
        ),
      },
      { num: 6, body: `<< /Type /Font /Subtype ${font} >>` },
      {
        num: 7,
        body: streamBody(
          '/Type /XObject /Subtype /Form /BBox [0 0 300 300] /Resources << /Font << /F1 6 0 R >> >>',
          words(3),
        ),
      },
      { num: 8, body: streamBody('', '500 0 0 0 500 1000 d1') },
      {
        num: 9,
        body: streamBody(
          '',
          '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange 1 beginbfrange <20> <7E> <0020> endbfrange endcmap end end',
        ),
      },
      { num: 10, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      {
        num: 11,
        body: streamBody(
          '/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /Font << /F2 10 0 R >> >>',
          'BT /F2 0.04 Tf 0.1 0.1 Td (Tiny) Tj ET',
        ),
      },
    ],
    1,
  );
}

async function recognized(text: string): Promise<Uint8Array> {
  const doc = await PdfDocument.open(page(SCAN));
  const boxes = text.split(' ').map((word, i) => {
    const x0 = 40 + i * 80;
    return { text: word, x0, x1: x0 + 70, y0: 88, y1: 101, confidence: 100 };
  });
  addInvisibleText(doc, 0, boxes, { width: 300, height: 300 });
  const out = doc.save();
  doc.dispose();
  return out;
}

const LAYERS: [string, () => Uint8Array | Promise<Uint8Array>, string?][] = [
  ['our own', () => recognized('Mister Smithson 1984')],
  ['our own, Chinese', () => recognized('合同 王小明 1984'), '王小明'],
  ['render mode 3', () => page(`${SCAN} ${words(3)}`)],
  ['in a form', () => page(`${SCAN} /Fm Do`)],
  ['no opacity', () => page(`${SCAN} ${words(0, '/Clear gs')}`)],
  ['no outlines', () => page(`${SCAN} ${words(0)}`, EMPTY_GLYPHS)],
  ['no outlines, turned', () => page(`${SCAN} q 0 1 -1 0 300 0 cm ${words(0)} Q`, EMPTY_GLYPHS)],
  ['no outlines, under the scan', () => page(`${words(0)} ${SCAN}`, EMPTY_GLYPHS)],
  ['a visible font under the scan', () => page(`${words(0, '', 11)} ${SCAN}`)],
];

const apply = (bytes: Uint8Array, op: Record<string, unknown>) =>
  applyPdfOps(bytes, [op], { readFile: () => new Uint8Array() });

it.each(LAYERS)('a phrase in hidden text is refused: %s', async (_, make, find = 'Smithson') => {
  const bytes = await make();
  const done = await apply(bytes, { op: 'pdf_redact_text', page: 1, find });
  expect(done).toMatchObject({
    ok: false,
    failure: {
      error: expect.stringMatching(new RegExp(`"${find}" .* page 1, a scan.*pdf_redact_area`)),
    },
  });
  const doc = await PdfDocument.open(bytes);
  // what Mark text asks
  const at = extractPageText(doc, 0).indexOf(find);
  expect(holdsHidden(doc, 0, at, find.length)).toBe(true);
  doc.dispose();
});

const AREA = { left: 100, bottom: 190, right: 180, top: 220 };

/** The box of the black pixels of a page, in points, and how many other pixels changed. */
async function drawn(before: Uint8Array, after: Uint8Array) {
  const [old, now] = await Promise.all([before, after].map((bytes) => PdfDocument.open(bytes)));
  const [{ data: was }, { data, width }] = [old!, now!].map((d) => renderPage(d, 0, { scale: 2 }));
  const box = { left: 300, bottom: 300, right: 0, top: 0 };
  let changed = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [x, y] = [((i / 4) % width) / 2, 300 - Math.floor(i / 4 / width) / 2];
    if (data[i]! < 64) {
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x + 0.5);
      box.bottom = Math.min(box.bottom, y - 0.5);
      box.top = Math.max(box.top, y);
    } else if (Math.abs(data[i]! - was![i]!) > 8 && data[i]! > 128) changed++;
  }
  const text = extractPageText(now!, 0);
  old!.dispose();
  now!.dispose();
  return { box, changed, text };
}

it.each(LAYERS)(
  'an area on a scan covers exactly the area and leaves no hidden text: %s',
  async (_, make) => {
    const bytes = await make();
    const done = await apply(bytes, { op: 'pdf_redact_area', areas: [{ page: 1, rect: AREA }] });
    if (!done.ok) throw new Error(done.failure.error);
    expect(done.warnings).toMatchObject([
      { code: 'redacted_page_became_picture', message: expect.stringContaining('pdf_ocr') },
    ]);
    const { box, changed, text } = await drawn(bytes, done.bytes!);
    expect(text).toBe('');
    // half a point around, for the pixels that the edges run through
    for (const side of ['left', 'bottom', 'right', 'top'] as const)
      expect(Math.abs(box[side] - AREA[side]), side).toBeLessThanOrEqual(1);
    expect(changed).toBeLessThan(500);

    const again = { left: 20, bottom: 40, right: 60, top: 60 };
    const twice = await apply(done.bytes!, {
      op: 'pdf_redact_area',
      areas: [{ page: 1, rect: again }],
    });
    expect(twice.ok).toBe(true);
    const phrase = await apply(done.bytes!, { op: 'pdf_redact_text', page: 1, find: 'Mister' });
    expect(phrase).toMatchObject({
      ok: false,
      failure: { error: expect.stringContaining('not in the text of page 1') },
    });
  },
);

it('a phrase in ordinary text beside a scan is redacted, and the hidden text of the page goes', async () => {
  const visible = 'BT 0 Tr /F2 12 Tf 40 30 Td (Seen by Quigley today) Tj ET';
  const bytes = page(`${SCAN} ${words(3)} ${visible}`);
  const done = await apply(bytes, { op: 'pdf_redact_text', page: 1, find: 'Quigley' });
  if (!done.ok) throw new Error(done.failure.error);
  expect(done.warnings).toMatchObject([{ code: 'redacted_page_became_picture' }]);
  const doc = await PdfDocument.open(done.bytes!);
  expect(extractPageText(doc, 0)).toBe('');
  doc.dispose();
});

it('text drawn visibly over a picture, in a scaled form too, is not hidden', async () => {
  const doc = await PdfDocument.open(page(`${SCAN} ${words(0)} q 300 0 0 300 0 0 cm /Small Do Q`));
  expect(extractPageText(doc, 0)).toContain('Tiny');
  expect(readLetters(doc, 0).filter(({ hidden }) => hidden)).toEqual([]);
  doc.dispose();
});

it('an area on a scan still looks for the words under it in the rest of the file', async () => {
  const bytes = page(`${SCAN} ${words(3)}`);
  const titled = await apply(bytes, { op: 'pdf_metadata_set', title: 'Letter to Smithson' });
  if (!titled.ok) throw new Error(titled.failure.error);
  const done = await apply(titled.bytes!, {
    op: 'pdf_redact_area',
    areas: [{ page: 1, rect: { ...AREA, left: 88, right: 158 } }],
  });
  expect(done).toMatchObject({
    ok: true,
    warnings: [
      { code: 'redacted_page_became_picture' },
      { code: 'redacted_text_elsewhere', message: expect.stringContaining('properties') },
    ],
  });
});
