// SPDX-License-Identifier: Apache-2.0
// A line whose letters no font at hand can draw anew never loses them to a break
// (docs/spec/pdf-reading-ui.md).
import { expect, it } from 'vitest';
import { resetFallbackFonts } from '@/engine/fonts/fallback';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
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
