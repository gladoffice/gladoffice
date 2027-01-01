// SPDX-License-Identifier: Apache-2.0
// A line whose letters no font at hand can draw anew never loses them to a break
// (docs/spec/pdf-reading-ui.md).
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ensureFontsForText, resetFallbackFonts } from '@/engine/fonts/fallback';
import { setFallbackFontSource } from '@/engine/text/config';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { objectsOf } from '@/engine/text/commands/splitObject';
import { close, open, reopen, runs } from './cov-obj-helpers';
import { buildClassicPdf, streamBody } from './pdfFixtures';

const LINES = ['one line of the paragraph', 'and another one below it', 'and the last of them'];
/** What the codes of a line read as, from its right end: Hebrew letters, which no standard PDF font has. */
const hebrew = (line: string) =>
  [...line]
    .map((ch) => (ch === ' ' ? ch : String.fromCharCode(ch.charCodeAt(0) - 0x61 + 0x5d0)))
    .reverse()
    .join('');

/** Lines in a Type 3 font, in which nothing can be written anew, an object a line. */
const page = (lines: string[]) =>
  buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 595 842] >>' },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /Contents 7 0 R /Resources << /Font << /F 4 0 R >> >> >>',
      },
      {
        num: 4,
        body: `<< /Type /Font /Subtype /Type3 /FontBBox [0 0 600 700] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /g 5 0 R >> /Encoding << /Type /Encoding /Differences [97${' /g'.repeat(26)}] >> /FirstChar 32 /LastChar 122 /Widths [${'600 '.repeat(91)}] /ToUnicode 6 0 R >>`,
      },
      { num: 5, body: streamBody('', '600 0 0 0 600 700 d1 0 0 500 700 re f') },
      {
        num: 6,
        body: streamBody(
          '',
          '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /U def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange 2 beginbfrange <20> <20> <0020> <61> <7A> <05D0> endbfrange endcmap end end',
        ),
      },
      {
        num: 7,
        body: streamBody(
          '',
          lines.map((line, i) => `BT /F 12 Tf 72 ${700 - 15 * i} Td (${line}) Tj ET`).join('\n'),
        ),
      },
    ],
    1,
  );

async function paragraph(lines = LINES) {
  resetFallbackFonts();
  const s = await open(page(lines));
  const [run] = runs(s);
  expect(run!.text.split('\n').map((line) => line.trim())).toEqual(lines.map(hebrew));
  // the wrap measures from the left edge
  expect(run!.paragraphLineSlots.some(({ softStart }) => softStart)).toBe(false);
  return { s, run: run! };
}

const savedText = async (s: Awaited<ReturnType<typeof open>>) => {
  const again = await reopen(s);
  const text = runs(again)
    .map((r) => r.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  close(again);
  return text;
};

it.each([
  ['a paragraph', LINES],
  ['a line of its own', LINES.slice(0, 1)],
])('a letter deleted in a Hebrew word of %s takes no other letter with it', async (_, lines) => {
  const { s, run } = await paragraph(lines);
  const { text } = run;
  const command = new EditTextCommand({
    pageIndex: 0,
    runId: run.id,
    nextText: text.slice(0, 2) + text.slice(3),
  });
  s.store.dispatch(command);
  expect(command.refused()).toBe(true);
  expect(runs(s)[0]!.text).toBe(text);
  expect(await savedText(s)).toBe(lines.map(hebrew).join(' '));
  close(s);
});

/** A page of `tests/fixtures`, turned left when asked, with no font at hand but the standard ones. */
async function fixture(name: string, turned: boolean) {
  resetFallbackFonts();
  const s = await open(new Uint8Array(readFileSync(`tests/fixtures/${name}.pdf`)));
  if (!turned) return s;
  const { module: m } = s.doc;
  const page = s.doc.page(0);
  for (const object of objectsOf(m, page.pagePtr))
    m.FPDFPageObj_Transform(object, 0, 1, -1, 0, 800, 0);
  page.markDirty();
  page.markNeedsGenerate();
  const again = await reopen(s);
  close(s);
  return again;
}

it.each([
  ['chromium-subset', false, 'Tidewater Print Co.', 'Tidewater™ Print Co.'],
  ['chromium-accents', false, 'Modèle de lettre à terme', 'Modèle… de lettre à terme'],
  ['chromium-accents', true, 'Modèle de lettre à terme', 'Modèle… de lettre à terme'],
])(
  'a letter that the page would not have afterwards refuses the edit: %s, turned %s',
  async (name, turned, text, nextText) => {
    const s = await fixture(name, turned);
    const before = await savedText(s);
    const objects = objectsOf(s.doc.module, s.doc.page(0).pagePtr);
    const { id } = runs(s).find((run) => run.text === text)!;
    const command = new EditTextCommand({ pageIndex: 0, runId: id, nextText });
    s.store.dispatch(command);
    expect(command.refused()).toBe(true);
    expect(runs(s).find((run) => run.id === id)!.text).toBe(text);
    expect(objectsOf(s.doc.module, s.doc.page(0).pagePtr)).toEqual(objects);
    expect(await savedText(s)).toBe(before);
    close(s);
  },
);

it('a letter the line has in a font of the file is typed again in that font, with its width', async () => {
  const typed = async (fontAtHand: boolean) => {
    resetFallbackFonts();
    setFallbackFontSource({
      bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
    });
    await ensureFontsForText('ś');
    const first = await open(new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf')));
    const type = (s: typeof first, letters: string) => {
      const [run] = runs(s);
      const nextText = `${run!.text}${letters}`;
      const command = new EditTextCommand({ pageIndex: 0, runId: run!.id, nextText });
      s.store.dispatch(command);
      expect(command.refused()).toBe(false);
    };
    type(first, 'ś');
    const s = await reopen(first);
    close(first);
    if (!fontAtHand) resetFallbackFonts();
    type(s, 'xśz');
    expect(await savedText(s)).toContain('dog.śxśz');
    const { bounds } = runs(s)[0]!;
    close(s);
    return bounds.x + bounds.width;
  };
  expect(await typed(false)).toBeCloseTo(await typed(true), 1);
});

it('Enter in a Hebrew line keeps every letter', async () => {
  const { s, run } = await paragraph();
  const { text } = run;
  const nextText = text.replace(' ', '\n');
  const command = new EditTextCommand({ pageIndex: 0, runId: run.id, nextText });
  s.store.dispatch(command);
  expect(command.refused()).toBe(false);
  expect(runs(s)[0]!.text).toBe(nextText);
  expect(await savedText(s)).toBe(LINES.map(hebrew).join(' '));
  s.store.undo();
  expect(runs(s)[0]!.text).toBe(text);
  expect(await savedText(s)).toBe(LINES.map(hebrew).join(' '));
  close(s);
});
