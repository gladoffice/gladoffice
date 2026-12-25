// SPDX-License-Identifier: Apache-2.0
// Whatever a mark touches, alone or in forms, shared or not: nothing under the mark is left in
// any object of the saved file, and the other pages look the same (docs/spec/editors/pdf.md,
// What redaction and Remove metadata take out).
import { zlibSync } from 'fflate';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { buildClassicPdf, streamBody } from '../engine/text/pdfFixtures';
import { redactBothWays, stubPdfiumWorker } from './helpers/pdfium-worker';
import { protectActions } from '@/app/protect/protectActions';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { readCanonicalPdf, type Value } from '@/engine/pdfdoc/compact';
import { isText, readText } from '@/engine/pdfdoc/stringSecurity';
import { PdfDocument } from '@/engine/pdfium/document';
import { markAreaRedaction } from '@/engine/pdfium/redact';
import { renderPage } from '@/engine/pdfium/render';
import { encryptDocument } from '@/engine/pdfium/security';
import { fromLatin1, toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { decodeFormContent } from '@/engine/text/pdfdoc/formContent';

beforeEach(stubPdfiumWorker);
afterEach(() => {
  documentStore.getState().close();
  vi.unstubAllGlobals();
});

/** Every kind draws in the square from 100,100 to 200,200; the mark covers a part of it. */
const MARK = { left: 110, bottom: 110, right: 150, top: 150 };
const SECRET = 'Smith';
const flate = (data: string) => toLatin1(zlibSync(fromLatin1(data)));

let state = Number(process.env.REDACTION_SEED ?? 20261224);
const random = (below: number) => {
  state = (Math.imul(state ^ (state >>> 15), state | 1) + 0x6d2b79f5) >>> 0;
  return ((state ^ (state >>> 14)) >>> 0) % below;
};
const pick = <T>(list: readonly T[]): T => list[random(list.length)]!;

/** 100 × 100 grey pixels, noise where the mark lies on them (rows from the top). */
const noise = Array.from({ length: 100 }, (_, y) =>
  Array.from({ length: 100 }, (_, x) =>
    y >= 50 && y < 90 && x >= 10 && x < 50 ? 1 + random(250) : 200,
  ),
);
const grey = noise.map((row) => String.fromCharCode(...row)).join('');
const bits = (inverse = 0) =>
  noise
    .map((row) =>
      Array.from({ length: 13 }, (_, i) =>
        String.fromCharCode(
          Array.from({ length: 8 }, (_, k) => ((row[i * 8 + k] ?? 200) > 128 ? 1 : 0)).reduce(
            (byte: number, bit) => byte * 2 + (bit ^ inverse),
            0,
          ),
        ),
      ).join(''),
    )
    .join('');
/** A run of the noise as each kind of picture holds it: grey, colour, and one bit a pixel. */
const line = noise[70]!.slice(15, 45);
const packed = [0, 1].map((inverse) => bits(inverse).slice(70 * 13 + 2, 70 * 13 + 6));
const RUNS = [
  String.fromCharCode(...line),
  line.map((v) => String.fromCharCode(v, v, v)).join(''),
  ...packed,
  ...packed.map((run) => Buffer.from(run, 'latin1').toString('hex')),
];

interface Drawing {
  data: string;
  /** entries of the resources by table */
  uses?: Record<string, string>;
  objects?: Record<number, string>;
}
const WORDS = `BT /F1 12 Tf 114 125 Td (${SECRET}) Tj ET BT /F1 12 Tf 114 180 Td (Public) Tj ET`;
const IMAGE = '/Type /XObject /Subtype /Image /Width 100 /Height 100 /Filter /FlateDecode';
const GREY = `${IMAGE} /BitsPerComponent 8 /ColorSpace /DeviceGray`;
const PLACED = 'q 100 0 0 100 100 100 cm /Im Do Q';
const FORM = '/Type /XObject /Subtype /Form /BBox [0 0 300 300]';
const FONT = '/Resources << /Font << /F1 6 0 R >> >>';
const picture = (dict: string, data = grey, more: Record<number, string> = {}): Drawing => ({
  data: PLACED,
  uses: { XObject: '/Im 20 0 R' },
  objects: { 20: streamBody(dict, flate(data)), ...more },
});
const glyphFont = (glyph: string, resources: string) =>
  `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1 1] /FontMatrix [1 0 0 1 0 0] /FirstChar 65 /LastChar 65 /Widths [1] /Encoding << /Type /Encoding /Differences [65 /a] >> /CharProcs << /a ${glyph} >> ${resources} >>`;
const glyphs = (resources: string): Drawing => ({
  data: 'BT /F3 100 Tf 100 100 Td (A) Tj ET',
  uses: { Font: '/F3 21 0 R', XObject: '/Im 20 0 R' },
  objects: {
    20: streamBody(GREY, flate(grey)),
    21: glyphFont('22 0 R', resources),
    22: streamBody('', '1 0 d0 q 1 0 0 1 0 0 cm /Im Do Q'),
  },
});
const pattern = (data: string, resources: string, objects = {}): Drawing => ({
  data: '/Pattern cs /P1 scn 100 100 100 100 re f',
  uses: { Pattern: '/P1 21 0 R' },
  objects: {
    21: streamBody(
      `/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 300 300] /XStep 300 /YStep 300 ${resources}`,
      data,
    ),
    ...objects,
  },
});
const masked = (data: string, resources: string, objects = {}): Drawing => ({
  data: 'q /G1 gs 0 g 100 100 100 100 re f Q',
  uses: {
    ExtGState: '/G1 << /Type /ExtGState /SMask << /Type /Mask /S /Luminosity /G 21 0 R >> >>',
  },
  objects: {
    21: streamBody(`${FORM} /Group << /S /Transparency /CS /DeviceGray >> ${resources}`, data),
    ...objects,
  },
});
const PICTURED = '/Resources << /XObject << /Im 20 0 R >> >>';
const SAMPLES = {
  20: streamBody(GREY, flate(grey)),
};
/** The corner of a path under the mark, as numbers that stand nowhere else. */
const CORNER = '123.25 131.75';

const KINDS: Record<string, Drawing> = {
  text: { data: WORDS },
  'text in pieces': {
    data: 'BT /F1 12 Tf 114 125 Td [(Smi) -20 <7468>] TJ ET BT /F1 12 Tf 114 180 Td (Public) Tj ET',
  },
  'invisible text': { data: `q ${WORDS.replace('BT', 'BT 3 Tr')} Q` },
  'text as a clip': { data: `q ${WORDS.replace('BT', 'BT 7 Tr')} 0 g 100 100 100 100 re f Q` },
  'text with a replacement': {
    data: `/Span << /ActualText (${SECRET}) >> BDC ${WORDS} EMC`,
  },
  'text with a named replacement': {
    data: `/Span /MC1 BDC ${WORDS} EMC`,
    uses: { Properties: `/MC1 << /ActualText (${SECRET}) >>` },
  },
  'text on a hidden layer': {
    data: `/OC /MC1 BDC ${WORDS} EMC`,
    uses: { Properties: '/MC1 30 0 R' },
  },
  'corner of a path': { data: `0.8 g 180 120 m ${CORNER} l 180 145 l h f` },
  'curve through the mark': {
    data: `2 w 105 130 m ${CORNER} ${CORNER} 180 130 c S`,
  },
  'clip in a shape': {
    data: `q 180 120 m ${CORNER} l 180 145 l h W n 0 g 100 100 100 100 re f Q`,
  },
  picture: picture(GREY),
  'picture in colour': picture(
    `${IMAGE} /BitsPerComponent 8 /ColorSpace /DeviceRGB`,
    [...grey].map((ch) => ch + ch + ch).join(''),
  ),
  'picture with a soft mask': picture(`${GREY} /SMask 23 0 R`, '\0'.repeat(10_000), {
    23: streamBody(GREY, flate(grey)),
  }),
  'picture with a stencil': picture(`${GREY} /Mask 23 0 R`, '\0'.repeat(10_000), {
    23: streamBody(`${IMAGE} /BitsPerComponent 1 /ImageMask true`, flate(bits())),
  }),
  'stencil picture': picture(`${IMAGE} /BitsPerComponent 1 /ImageMask true`, bits()),
  'inline picture': {
    data: `q 100 0 0 100 100 100 cm BI /W 100 /H 100 /BPC 1 /CS /G /F /AHx ID ${Buffer.from(bits(), 'latin1').toString('hex')}> EI Q`,
  },
  'pattern of words': pattern(WORDS, FONT),
  'pattern of a picture': pattern(PLACED, PICTURED, SAMPLES),
  'soft mask of words': masked(`1 g ${WORDS}`, FONT),
  'soft mask of a picture': masked(PLACED, PICTURED, SAMPLES),
  'Type 3 glyph': glyphs(PICTURED),
  'Type 3 glyph without resources': glyphs(''),
  shading: {
    data: 'q 100 100 100 100 re W n /S1 sh Q',
    uses: { Shading: '/S1 21 0 R' },
    objects: {
      21: '<< /ShadingType 2 /ColorSpace /DeviceGray /Coords [100 0 200 0] /Function 22 0 R >>',
      22: streamBody(
        '/FunctionType 0 /Domain [0 1] /Range [0 1] /Size [100] /BitsPerSample 8',
        String.fromCharCode(...noise[70]!),
      ),
    },
  },
};

const TABLES = ['Font', 'XObject', 'Pattern', 'ExtGState', 'Shading', 'Properties'];

/** Page 1 draws the kind, `depth` forms deep; page 2 the same, or other parts of its resources. */
function file(kind: string, depth: number, resources: string, same: boolean) {
  const { data, uses = {}, objects = {} } = KINDS[kind]!;
  const bodies: Record<number, string> = { ...objects };
  const inherits = resources === 'inherited';
  const entries: Record<string, string> = { ...uses };
  entries.Font = `/F1 6 0 R /F9 32 0 R ${uses.Font ?? ''}`;
  const forms = Array.from({ length: depth }, (_, i) => `/T${i} ${40 + i} 0 R`).join(' ');
  entries.XObject = `/Other 31 0 R ${forms} ${uses.XObject ?? ''}`;
  const tables = TABLES.filter((table) => entries[table]);
  const dict = `<< ${tables
    .map((table, i) => {
      if (resources !== 'numbered tables') return `/${table} << ${entries[table]} >>`;
      bodies[10 + i] = `<< ${entries[table]} >>`;
      return `/${table} ${10 + i} 0 R`;
    })
    .join(' ')} >>`;
  bodies[2] = dict;
  const own = resources === 'numbered' || inherits ? '2 0 R' : dict;
  for (let i = 0; i < depth; i++)
    bodies[40 + i] = streamBody(
      `${FORM} ${random(3) || !i ? `/Resources ${own}` : ''}`,
      i ? `q /T${i - 1} Do Q` : data,
    );
  const drawing = depth ? `q /T${depth - 1} Do Q` : data;
  const page = (contents: string) =>
    `<< /Type /Page /Parent 1 0 R /Contents ${contents} ${inherits ? '' : `/Resources ${own}`} >>`;
  Object.assign(bodies, {
    1: `<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /MediaBox [0 0 300 300] ${inherits ? '/Resources 2 0 R' : ''} >>`,
    3: page('[7 0 R 8 0 R]'),
    4: page(same ? '[7 0 R 9 0 R]' : '9 0 R'),
    5: '<< /Type /Catalog /Pages 1 0 R /OCProperties << /OCGs [30 0 R] /D << /OFF [30 0 R] >> >> >>',
    6: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    7: streamBody('', drawing),
    8: streamBody('', 'BT /F1 12 Tf 20 50 Td (Page one) Tj ET'),
    9: streamBody('', 'BT /F1 12 Tf 20 20 Td (Page two) Tj /F9 20 Tf (A) Tj ET q /Other Do Q'),
    30: '<< /Type /OCG /Name (Layer) >>',
    31: streamBody(`${FORM} ${FONT}`, '0 0 1 rg 210 210 50 50 re f'),
    // a glyph that draws from the page's resources, the secret's among them
    32: glyphFont('33 0 R', ''),
    33: streamBody('', '1 0 d0 0 0 1 1 re f q .001 0 0 .001 0 0 cm /Other Do Q'),
  });
  return buildClassicPdf(
    Object.entries(bodies).map(([num, body]) => ({ num: Number(num), body })),
    5,
  );
}

/** Where the secret still is in the file: by words, picture bytes, or corners of a path. */
async function remainders(bytes: Uint8Array, password?: string): Promise<string[]> {
  let plain = bytes;
  if (password) {
    const doc = await PdfDocument.open(bytes, password);
    plain = doc.saveWithoutSecurity();
    doc.dispose();
  }
  const pdf = readCanonicalPdf(plain);
  const found: string[] = [];
  const look = (num: number, text: string) => {
    if (text.includes(SECRET)) found.push(`words in ${num}`);
    if (RUNS.some((run) => text.includes(run))) found.push(`picture in ${num}`);
    if (/123\.25|131\.75/.test(text)) found.push(`corner in ${num}`);
  };
  const strings = (num: number, value: Value): void => {
    if (value.kind === 'atom') look(num, isText(value) ? readText(value) : value.raw);
    if (value.kind === 'array') value.items.forEach((item) => strings(num, item));
    if (value.kind === 'dict') value.pairs.forEach((pair) => strings(num, pair.value));
  };
  for (const num of pdf.numbers) {
    const object = pdf.object(num);
    strings(num, object.value);
    if (!object.stream) continue;
    const drawing = decodeFormContent(pdf, object);
    look(num, drawing);
    const shown = drawing.match(/\((?:\\.|[^\\)])*\)|<[\da-f\s]+>/gi) ?? [];
    look(num, shown.map((raw) => readText({ kind: 'atom', raw })).join(''));
    // the picture of a whole page, black under the mark
    const [width, height] = ['Width', 'Height'].map((key) => {
      const pairs = object.value.kind === 'dict' ? object.value.pairs : [];
      const size = pairs.find((pair) => pair.key === `/${key}`)?.value;
      return size?.kind === 'atom' ? Number(size.raw) : 0;
    }) as [number, number];
    if (width < 500) continue;
    const scale = width / 300;
    for (let y = Math.ceil((300 - MARK.top) * scale); y < (300 - MARK.bottom) * scale - 1; y++) {
      const from = (y * width + Math.ceil(MARK.left * scale)) * 3;
      const row = drawing.slice(from, from + Math.floor((MARK.right - MARK.left) * scale - 1) * 3);
      if (/[^\0]/.test(row)) {
        found.push(`pixels of the page in ${num}, ${width} × ${height}`);
        break;
      }
    }
  }
  return found;
}

/** Pixels that differ by more than `least` between two drawings of a page, but under the mark. */
async function changes(
  a: Uint8Array,
  b: Uint8Array,
  page: number,
  least: number,
  password?: string,
) {
  const [before, after] = await Promise.all(
    [a, b].map(async (bytes) => {
      const doc = await PdfDocument.open(bytes, password);
      const { data } = renderPage(doc, page, { scale: 1 });
      doc.dispose();
      return data;
    }),
  );
  let count = 0;
  for (let i = 0; i < before!.length; i += 4) {
    const x = (i / 4) % 300;
    const y = 300 - Math.floor(i / 4 / 300);
    const marked =
      x > MARK.left - 3 && x < MARK.right + 3 && y > MARK.bottom - 3 && y < MARK.top + 3;
    if ((page || !marked) && Math.abs(before![i]! - after![i]!) > least) count++;
  }
  return count;
}

const DEPTHS = [0, 1, 6];
const RESOURCES = ['own', 'numbered', 'numbered tables', 'inherited'];

it('nothing under a mark is left, whatever it touches, and no other page changes', async () => {
  const store = documentStore.getState;
  const faults: string[] = [];
  const rounds = Number(process.env.REDACTION_ROUNDS ?? 1);
  let cases = 0;
  for (let round = 0; round < rounds; round++)
    for (const kind of Object.keys(KINDS))
      for (const depth of DEPTHS) {
        const same = !random(3);
        const resources = pick(RESOURCES);
        const password = random(5) ? undefined : 'own';
        const revised = !random(3);
        const why = JSON.stringify({ kind, depth, resources, same, password, revised });
        cases++;
        const made = file(kind, depth, resources, same);
        let bytes = made;
        const doc = await PdfDocument.open(bytes);
        if (password) encryptDocument(doc, { userPassword: 'user', ownerPassword: password });
        // an older revision holds what the newer one redacts
        if (revised) markAreaRedaction(doc, 0, MARK);
        if (password || revised) bytes = doc.save({ incremental: revised && !password });
        doc.dispose();
        try {
          expect(await remainders(made), 'is there at first').not.toEqual([]);
          await store().openBytes({ name: 'a.pdf', bytes }, password);
          const pages = revised ? [] : [{ index: 0, rect: MARK }];
          const apply = () => protectActions.applyRedactions(false, {}, pages);
          const done = await redactBothWays(apply, false, pages);
          expect(done, uiStore.getState().errorDialog?.message).toBeTruthy();
          const first = store().file!.bytes;
          expect(await changes(bytes, first, 1, 0, password), 'page 2 changed').toBe(0);
          // a picture of a page is drawn at another resolution, so its edges differ a little
          expect(await changes(bytes, first, 0, 128, password), 'page 1 changed').toBeLessThan(30);
          if (same) {
            await protectActions.applyRedactions(false, {}, [{ index: 1, rect: MARK }]);
            expect(await changes(first, store().file!.bytes, 0, 0, password), 'back').toBe(0);
          }
          expect(await remainders(store().file!.bytes, password), 'left in the file').toEqual([]);
        } catch (error) {
          faults.push(`${why}: ${(error as Error).message.split('\n')[0]}`);
        }
      }
  expect(faults, `${faults.length} of ${cases}`).toEqual([]);
}, 600_000);
