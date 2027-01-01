// SPDX-License-Identifier: Apache-2.0
// Typed letter by letter, a text is one object a letter. Between narrow glyphs the ink stands far
// apart where the pen does not move at all: no space (docs/spec/editors/pdf.md, Text read into boxes).
import '../helpers/pdfium';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { getPdfium } from '@/engine/pdfium/module';
import { withUtf16 } from '@/engine/pdfium/memory';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { saveDocumentBytes } from '../helpers/fixtures';
import { repoFont } from '../helpers/ownOrigin';
import { close, open, reopen, runs } from './cov-obj-helpers';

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

it.each([12, 18, 24, 48])('a word typed after a 1 stays in its line at %s pt', async (size) => {
  let session = await open(await page('Helvetica', [{ text: 'Minutes', size }]));
  for (const word of [' 1', ' river']) {
    type(session, 0, word);
    const next = await reopen(session);
    close(session);
    session = next;
  }
  expect(texts(session)).toEqual(['Minutes 1 river']);
  close(session);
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
