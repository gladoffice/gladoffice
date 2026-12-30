// SPDX-License-Identifier: Apache-2.0
// A page whose marks touch more than plain text and paths becomes a picture
// (docs/spec/editors/pdf.md, What redaction and Remove metadata take out).
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { RED_JPEG } from './helpers/red-jpeg';
import { extractImages } from '@/engine/convert/extractImages';
import { PdfDocument } from '@/engine/pdfium/document';
import { addLink, readLinks, type Rect } from '@/engine/pdfium/links';
import { placed, readPageImages, type Matrix } from '@/engine/pdfium/page-images';
import { applyRedactions, markAreaRedaction } from '@/engine/pdfium/redact';
import { renderPage } from '@/engine/pdfium/render';
import { extractPageText } from '@/engine/pdfium/text';
import { withNotes } from '@/engine/pdfium/text-places';
import { applyPdfOps } from '@/headless/apply';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

const PHOTO = { left: 60, bottom: 220, right: 160, top: 320 };

/** How a page of 400 × 500 is drawn to stand upright once it is turned by /Rotate. */
const UPRIGHT: Record<number, Matrix> = {
  0: [1, 0, 0, 1, 0, 0],
  90: [0, 1, -1, 0, 400, 0],
  180: [-1, 0, 0, -1, 400, 500],
  270: [0, -1, 1, 0, 0, 500],
};

/** A photo with the word "Secret" on it, "Public words" above, and the text of a form below. */
function page(turn = 0, more = '', pixels = 8): Uint8Array {
  return buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 400 500] >>' },
      {
        num: 3,
        body: `<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Rotate ${turn} ${more} /Resources << /Font << /F1 6 0 R >> /XObject << /Im 5 0 R /Fm 7 0 R >> >> >>`,
      },
      {
        num: 4,
        body: streamBody(
          '',
          `${UPRIGHT[turn]!.join(' ')} cm q 100 0 0 100 60 220 cm /Im Do Q BT /F1 14 Tf 80 260 Td (Secret) Tj ET BT /F1 14 Tf 80 360 Td (Public words) Tj ET /Fm Do`,
        ),
      },
      {
        num: 5,
        body: streamBody(
          `/Type /XObject /Subtype /Image /Width ${pixels} /Height ${pixels} /ColorSpace /DeviceGray /BitsPerComponent 8`,
          'P'.repeat(pixels * pixels),
        ),
      },
      { num: 6, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      {
        num: 7,
        body: streamBody(
          '/Type /XObject /Subtype /Form /BBox [0 0 400 500] /Resources << /Font << /F1 6 0 R >> >>',
          'BT /F1 14 Tf 80 150 Td (In a form) Tj ET',
        ),
      },
    ],
    1,
  );
}

const MARK = { left: 70, bottom: 250, right: 150, top: 280 };

async function redact(doc: PdfDocument, mark: Rect) {
  markAreaRedaction(doc, 0, mark);
  const applied = await applyRedactions(doc);
  const saved = await PdfDocument.open(doc.save());
  doc.dispose();
  return { applied, saved };
}

it.each([0, 90, 180, 270])(
  'a page as a picture looks the same and holds no text, turned by %i degrees and cropped',
  async (turn) => {
    const doc = await PdfDocument.open(page(turn, '/CropBox [20 20 380 460]'));
    const at = (rect: Rect) => placed(UPRIGHT[turn]!, rect);
    addLink(doc, 0, at({ left: 80, bottom: 355, right: 160, top: 375 }), {
      uri: 'https://example.com/',
    });
    const before = renderPage(doc, 0, { scale: 1 });
    const { applied, saved } = await redact(doc, at(MARK));
    expect(applied).toEqual({ pages: [0], pictures: [0], removed: [] });

    expect(extractPageText(saved, 0)).toBe('');
    expect(readLinks(saved, 0).map((link) => link.uri)).toEqual(['https://example.com/']);

    const after = renderPage(saved, 0, { scale: 1 });
    expect([after.width, after.height]).toEqual([before.width, before.height]);
    let black = 0;
    let changed = 0;
    for (let i = 0; i < before.data.length; i += 4) {
      const by = Math.abs(before.data[i]! - after.data[i]!);
      if (!after.data[i]) black++;
      else if (by > 100) changed++;
    }
    expect(black).toBeGreaterThan(80 * 30 * 0.95);
    // the edges of the letters and of the black box, of 158,400 pixels
    expect(changed).toBeLessThan(600);
    saved.dispose();
  },
);

it('a page as a picture has 200 dots per inch, and 300 when a picture on it is sharper', async () => {
  const dpi = async (bytes: Uint8Array) => {
    const { saved } = await redact(await PdfDocument.open(bytes), MARK);
    const [picture, ...others] = readPageImages(saved, 0);
    expect(others).toEqual([]);
    saved.dispose();
    return Math.round((picture!.pixels!.width / 400) * 72);
  };
  expect(await dpi(page())).toBe(200);
  expect(await dpi(page(0, '', 270))).toBe(200);
  expect(await dpi(page(0, '', 290))).toBe(300);
});

it('a mark on plain text leaves a photo elsewhere on the page as it is', async () => {
  const doc = await PdfDocument.open(page());
  const { applied, saved } = await redact(doc, { left: 70, bottom: 355, right: 122, top: 375 });
  expect(applied).toEqual({ pages: [0], pictures: [], removed: [] });
  expect(extractPageText(saved, 0)).toMatch(/^Secret\s+words\s+In a form$/);
  expect(readPageImages(saved, 0)).toMatchObject([
    { rect: PHOTO, pixels: { width: 8, height: 8 } },
  ]);
  saved.dispose();
});

it('the command line and the assistant name the pages that became pictures', async () => {
  const bytes = page();
  const run = (op: Record<string, unknown>) =>
    applyPdfOps(bytes, [op], { readFile: () => new Uint8Array() });
  const told = {
    code: 'redacted_page_became_picture',
    message: expect.stringMatching(/^page 1 became a picture without any text, because /),
  };
  expect(await run({ op: 'pdf_redact_area', areas: [{ page: 1, rect: MARK }] })).toMatchObject({
    ok: true,
    warnings: [told],
  });
  // the word stands on the photo
  expect(await run({ op: 'pdf_redact_text', page: 1, find: 'Secret' })).toMatchObject({
    ok: true,
    warnings: [told],
  });
  expect(await run({ op: 'pdf_redact_text', page: 1, find: 'Public' })).toMatchObject({
    ok: true,
    warnings: [],
  });
  expect(withNotes('Done.', { places: [2], pictures: [1, 3], removed: ['Total', 4] })).toMatch(
    /^Done\. Note: pages 1, 3 became a picture .*; also removed, .*: the form field "Total", notes on page 4; .*page 2/,
  );
});

it('the redaction ops that follow one another in a batch are marked before one makes the page a picture', async () => {
  const run = (...ops: Record<string, unknown>[]) =>
    applyPdfOps(page(), ops, { readFile: () => new Uint8Array() });
  const area = { op: 'pdf_redact_area', areas: [{ page: 1, rect: MARK }] };
  const words = (find: string) => ({ op: 'pdf_redact_text', page: 1, find });
  for (const first of [area, words('Secret')]) {
    const done = await run(first, words('Public words'));
    if (!done.ok) throw new Error(done.failure.error);
    expect(done.records).toHaveLength(2);
    expect(done.warnings).toHaveLength(1);
    const doc = await PdfDocument.open(done.bytes!);
    expect(extractPageText(doc, 0)).toBe('');
    const { data } = renderPage(doc, 0, { scale: 1 });
    const at = (x: number, y: number) => data[4 * ((500 - y) * 400 + x)];
    expect([at(100, 365), at(100, 265), at(200, 100)]).toEqual([0, 0, 255]);
    doc.dispose();
  }
  // the op that names a text the page does not hold is the one refused
  expect(await run(area, words('Public words'), words('Nobody'))).toMatchObject({
    ok: false,
    failure: { index: 2, error: '"Nobody" is not in the text of page 1' },
  });
});

it('a text looked for on a page that is a picture is never said to be gone', async () => {
  const words = { op: 'pdf_redact_text', page: 1, find: 'Public words' };
  const rotate = { op: 'pdf_pages_rotate', pages: [1], quarterTurns: 1 };
  const area = { op: 'pdf_redact_area', areas: [{ page: 1, rect: MARK }] };
  const env = { readFile: () => new Uint8Array() };
  const picture = await applyPdfOps(page(), [area], env);
  if (!picture.ok) throw new Error(picture.failure.error);
  const error = expect.stringMatching(/^page 1 is a picture, its text cannot be searched: /);
  expect(await applyPdfOps(picture.bytes, [words], env)).toMatchObject({
    failure: { index: 0, error },
  });
  expect(await applyPdfOps(page(), [area, rotate, words], env)).toMatchObject({
    failure: { index: 2, error },
  });
});

/** A page of 400 by 500 points, listed `count` times, with a red JPEG over its lower `height` points. */
const scan = (height: number, count = 1) =>
  buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      {
        num: 2,
        body: `<< /Type /Pages /Kids [${Array.from({ length: count }, (_, i) => `${10 + i} 0 R`).join(' ')}] /Count ${count} /MediaBox [0 0 400 500] >>`,
      },
      ...Array.from({ length: count }, (_, i) => ({
        num: 10 + i,
        body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /XObject << /Im 5 0 R >> >> >>',
      })),
      { num: 4, body: streamBody('', `q 400 0 0 ${height} 0 0 cm /Im Do Q`) },
      {
        num: 5,
        body: streamBody(
          '/Type /XObject /Subtype /Image /Width 80 /Height 80 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',
          Buffer.from(RED_JPEG).toString('latin1'),
        ),
      },
    ],
    1,
  );

it.each([
  ['a page that JPEGs fill is stored as a JPEG, drawn with its black boxes', 500, false, 'jpeg'],
  ['a page that they do not fill stays without loss', 200, false, 'png'],
  ['a page stays without loss where no JPEG can be made', 500, true, 'png'],
])('%s', async (_, height, fails, kind) => {
  const mark = { left: 100, bottom: 50, right: 200, top: 100 };
  const seen: number[][] = [];
  const done = await applyPdfOps(
    scan(height),
    [{ op: 'pdf_redact_area', areas: [{ page: 1, rect: mark }] }],
    {
      readFile: () => new Uint8Array(),
      encodeJpeg: async (rgba, width, pixelHeight) => {
        if (fails) throw new Error('no browser');
        const at = (x: number, y: number) =>
          4 * (Math.round(((500 - y) / 500) * pixelHeight) * width + Math.round((x / 400) * width));
        seen.push([...rgba.slice(at(150, 75), at(150, 75) + 3), rgba[at(300, 75)]!]);
        return RED_JPEG;
      },
    },
  );
  if (!done.ok) throw new Error(done.failure.error);
  expect(seen).toEqual(kind === 'jpeg' ? [[0, 0, 0, expect.any(Number)]] : []);
  if (seen[0]) expect(seen[0][3]).toBeGreaterThan(200);
  const doc = await PdfDocument.open(done.bytes!);
  expect((await extractImages(doc)).map((image) => image.kind)).toEqual([kind]);
  doc.dispose();
});

it('a redaction whose pictures could not be saved is refused after a few pages', async () => {
  const doc = await PdfDocument.open(scan(500, 200));
  for (let i = 0; i < 200; i++) markAreaRedaction(doc, i, MARK);
  const large = new Uint8Array(6e6);
  large.set(RED_JPEG);
  let made = 0;
  const encodeJpeg = async () => (made++, large);
  await expect(applyRedactions(doc, { encodeJpeg })).rejects.toMatchObject({
    code: 'OUT_OF_MEMORY',
    message: expect.stringContaining('split it first'),
  });
  expect(made).toBe(10);
  doc.dispose();
});
