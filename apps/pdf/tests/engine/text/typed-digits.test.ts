// SPDX-License-Identifier: Apache-2.0
// Typed letter by letter, a text is one object a letter. Between narrow glyphs the ink stands far
// apart where the pen does not move at all: no space (docs/spec/pdf-reading-ui.md, Text read into boxes).
import '../helpers/pdfium';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { getPdfium } from '@/engine/pdfium/module';
import { withUtf16 } from '@/engine/pdfium/memory';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { saveDocumentBytes } from '../helpers/fixtures';
import { repoFont } from '../helpers/ownOrigin';
import { close, open, reopen, runs } from './cov-obj-helpers';
import { buildClassicPdf } from './pdfFixtures';

const TRUETYPE = 2;
const FONTS: Record<string, () => Uint8Array | string> = {
  Helvetica: () => 'Helvetica',
  'Times-Roman': () => 'Times-Roman',
  Courier: () => 'Courier',
  'Noto Sans': () => readFileSync('assets/fonts/NotoSans-Regular.ttf'),
  Carlito: () => repoFont('Carlito-Regular.ttf'),
  'Liberation Serif': () => repoFont('LiberationSerif-Regular.ttf'),
};

/** A page with a line of each text at each size, in one font. */
async function page(font: Uint8Array | string, lines: { text: string; size: number }[]) {
  const m = await getPdfium();
  const doc = m.FPDF_CreateNewDocument();
  const sheet = m.FPDFPage_New(doc, 0, 842, 842);
  let face: number;
  if (typeof font === 'string') face = m.FPDFText_LoadStandardFont(doc, font);
  else {
    const at = m.pdfium.wasmExports.malloc(font.length);
    (m.pdfium as unknown as { HEAPU8: Uint8Array }).HEAPU8.set(font, at);
    face = m.FPDFText_LoadFont(doc, at, font.length, TRUETYPE, true);
  }
  lines.forEach(({ text, size }, i) => {
    const object = m.FPDFPageObj_CreateTextObj(doc, face, size);
    withUtf16(m, text, (ptr) => m.FPDFText_SetText(object, ptr));
    m.FPDFPageObj_Transform(object, 1, 0, 0, 1, 57, 760 - i * 100);
    m.FPDFPage_InsertObject(sheet, object);
  });
  m.FPDFPage_GenerateContent(sheet);
  m.FPDF_ClosePage(sheet);
  const bytes = saveDocumentBytes(m, doc);
  m.FPDF_CloseDocument(doc);
  return bytes;
}

type Session = Awaited<ReturnType<typeof open>>;
function type(session: Session, line: number, text: string) {
  const { id } = runs(session)[line]!;
  for (const key of text) {
    const run = runs(session).find((each) => each.id === id)!;
    session.store.dispatch(
      new EditTextCommand({ pageIndex: 0, runId: id, nextText: run.text + key }),
    );
  }
}
const texts = (session: Session) => runs(session).map(({ text }) => text);

const WORDS = [' and 12', ' 11', ' 111', ' 1l1i', ' i.i,1', ' 1.1', ' 1,1'];

it.each(Object.keys(FONTS))('narrow letters typed in %s stay one word', async (name) => {
  const start = WORDS.map((_, i) => ({ text: `Sum ${'abcdefg'[i]}`, size: 12 }));
  const typing = await open(await page(FONTS[name]!(), start));
  WORDS.forEach((word, i) => type(typing, i, word));
  const read = await reopen(typing);
  expect(texts(read)).toEqual(start.map(({ text }, i) => text + WORDS[i]));
  close(read);
  close(typing);
});

const drawing = (content: string, font = 'Helvetica') =>
  buildClassicPdf(
    [
      { num: 1, body: '<</Type/Catalog/Pages 2 0 R>>' },
      { num: 2, body: '<</Type/Pages/Kids[3 0 R]/Count 1>>' },
      {
        num: 3,
        body: '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>',
      },
      { num: 4, body: `<</Type/Font/Subtype/Type1/BaseFont/${font}>>` },
      { num: 5, body: `<</Length ${content.length}>>\nstream\n${content}\nendstream` },
    ],
    1,
  );

/** What the page drawn by `content` reads as, its boxes from left to right. */
async function drawn(content: string, font?: string) {
  const session = await open(drawing(content, font));
  const read = texts(session).map((text) => text.trim());
  close(session);
  return read;
}

it.each([
  ['1.44 Tc', '11 11'],
  // the same places, by the way of the pen alone
  ['0 Tc', '1 1 1 1'],
])('digits an object each and %s read %s', async (spacing, expected) => {
  // a digit is 6.672 wide, a space 3.336
  const digits = [50, 58.112, 69.56, 77.672].map((x) => `1 0 0 1 ${x} 700 Tm (1) Tj`);
  expect(await drawn(`BT /F1 12 Tf ${spacing} ${digits.join(' ')} ET`)).toEqual([expected]);
});

it('a 1 typed after a letter-spaced number stays in it', async () => {
  const typing = await open(drawing('BT /F1 12 Tf 1.44 Tc 50 700 Td (Sum 1011) Tj ET'));
  type(typing, 0, '1');
  const read = await reopen(typing);
  expect(texts(read)).toEqual(['Sum 10111']);
  close(read);
  close(typing);
});

it('a cell that ends in a space stays apart from the next cell', async () => {
  const cells = 'BT /F1 12 Tf 50 700 Td (1001 ) Tj 40 0 Td (2002) Tj ET';
  expect(await drawn(cells, 'Courier')).toEqual(['1001', '2002']);
});

it.each(['Helvetica', 'Times-Roman', 'Carlito'])(
  'a word typed after a 1 in a large %s title stays in it',
  async (font) => {
    const sizes = [24, 36, 60];
    const typing = await open(
      await page(
        FONTS[font]!(),
        sizes.map((size) => ({ text: 'Minutes', size })),
      ),
    );
    sizes.forEach((_, i) => type(typing, i, ' 1 river'));
    const read = await reopen(typing);
    expect(texts(read)).toEqual(sizes.map(() => 'Minutes 1 river'));
    close(read);
    close(typing);
  },
);

it('large cells with a space drawn in the first stay apart', async () => {
  const cells = 'BT /F1 36 Tf 50 700 Td (1) Tj ( ) Tj 48 0 Td (2) Tj ET';
  expect(await drawn(cells)).toEqual(['1', '2']);
});

it.each([
  ['a rule', '76 690 m 76 730 l S'],
  ['the side of a box', '76 690 60 40 re S'],
])('large cells with %s between them stay apart', async (_, path) => {
  const cells = 'BT /F1 36 Tf 50 700 Td (1) Tj 32 0 Td (2) Tj ET';
  expect(await drawn(cells)).toEqual(['1 2']);
  expect(await drawn(`${path} ${cells}`)).toEqual(['1', '2']);
});

it('a slanted text keeps its space after a 1', async () => {
  const slanted = 'BT /F1 12 Tf 1 0 0.2 1 50 700 Tm (1) Tj 8.3 0 Td (in 5) Tj ET';
  expect(await drawn(slanted)).toEqual(['1 in 5']);
});

it('a space drawn after a 1 in a large heading is not read twice', async () => {
  const heading = 'BT /F1 36 Tf 50 700 Td (A) Tj ( ) Tj (Year 1) Tj ( ) Tj (review) Tj ET';
  expect((await drawn(heading)).join(' ')).toBe('A Year 1 review');
});

it.each([
  ['Chinese', '中文', '中文11', () => readFileSync('tests/fixtures/fonts/NotoSansSC-Test.ttf')],
  // drawn from left to right, as a PDF holds it
  [
    'Hebrew',
    [...'שלום'].reverse().join(''),
    'שלום11',
    () => repoFont('LiberationSans-Regular.ttf'),
  ],
])('digits typed beside %s stay with it', async (_, text, expected, font) => {
  const typing = await open(await page(font(), [{ text, size: 12 }]));
  type(typing, 0, '11');
  const read = await reopen(typing);
  expect(texts(read)).toEqual([expected]);
  close(read);
  close(typing);
});
