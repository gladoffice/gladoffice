// SPDX-License-Identifier: Apache-2.0
// Coverage: every text command of the PDF Edit tab changes the run model, Undo restores it,
// and the saved PDF (reopened and read again) carries the change.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import '../helpers/pdfium';
import { openForEditing, readPage, serialize, type EditSession } from '@/engine/text/session';
import { setFallbackFontSource } from '@/engine/text/config';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import type { TextRunSnapshot } from '@/engine/text/types';
import { SetColourCommand } from '@/engine/text/commands/SetColourCommand';
import { SetFontSizeCommand } from '@/engine/text/commands/SetFontSizeCommand';
import { SetTextOutlineCommand } from '@/engine/text/commands/SetTextOutlineCommand';
import { SetFontFamilyCommand } from '@/engine/text/commands/SetFontFamilyCommand';
import { DuplicateRunCommand } from '@/engine/text/commands/DuplicateRunCommand';
import { MoveTextRunCommand } from '@/engine/text/commands/MoveTextRunCommand';
import { MergeRunsCommand } from '@/engine/text/commands/MergeRunsCommand';
import { UngroupParagraphCommand } from '@/engine/text/commands/UngroupParagraphCommand';
import { AlignParagraphLinesCommand } from '@/engine/text/commands/AlignParagraphLinesCommand';
import { ReflowWrapCommand } from '@/engine/text/commands/ReflowWrapCommand';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { singleContentPdf } from './pdfFixtures';

const SUBSET = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
const PARAGRAPH = new Uint8Array(readFileSync('tests/fixtures/stirling/paragraph-sample.pdf'));
const FOX = 'The quick brown fox jumps over the lazy dog.';
const PACK = 'Pack my box with five dozen liquor jugs. 0123456789';
const WORDS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'theta', 'kappa'];

/** One line of Helvetica where every word is its own text object: the shape ReflowWrap moves. */
const HELVETICA: Record<string, number> = {
  a: 556,
  b: 556,
  d: 556,
  e: 556,
  g: 556,
  h: 556,
  i: 222,
  k: 500,
  l: 222,
  m: 833,
  n: 556,
  o: 556,
  p: 556,
  s: 500,
  t: 278,
  z: 500,
};
function wordObjectsPdf(): Uint8Array {
  let x = 72;
  let content = '';
  for (const w of WORDS) {
    content += `BT /F1 12 Tf ${x} 700 Td (${w}) Tj ET\n`;
    x += ([...w].reduce((sum, c) => sum + HELVETICA[c]!, 0) * 12) / 1000 + 3.336;
  }
  return singleContentPdf(content);
}

beforeAll(() => {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
});

async function open(bytes: Uint8Array): Promise<EditSession> {
  const session = await openForEditing(bytes);
  readPage(session.store, 0);
  return session;
}

function runs(session: EditSession): TextRunSnapshot[] {
  return session.store.getState().pages[0]!.runs;
}

function runWith(session: EditSession, text: string): TextRunSnapshot {
  const run = runs(session).find((r) => r.text.includes(text));
  if (!run) throw new Error(`no run with ${text}`);
  return run;
}

/** Save, reopen in a fresh editing session and read page 1 again. */
async function saveAndReread(session: EditSession): Promise<{
  runs: TextRunSnapshot[];
  text: string;
  bytes: Uint8Array;
}> {
  const bytes = await serialize(session.doc);
  session.pdf.dispose();
  const reopened = await open(bytes);
  const plain = await PdfDocument.open(bytes);
  try {
    return { runs: runs(reopened), text: extractPageText(plain, 0), bytes };
  } finally {
    plain.dispose();
    reopened.pdf.dispose();
  }
}

/** Right edge of each line of a paragraph run, read from the live model. */
function lineRights(session: EditSession, runId: string): number[] {
  const run = session.doc.page(0).findRun(runId)!;
  return run.paragraphLineSlots.map((s) => Math.max(...s.mergedFromBounds.map((b) => b.right)));
}

describe('PDF text commands: effect, Undo and saved bytes', () => {
  it('SetColour recolours the run, Undo restores black, the saved PDF keeps the new colour', async () => {
    const s = await open(SUBSET);
    const fox = runWith(s, FOX);
    const red = { r: 220, g: 20, b: 30, a: 255 };
    s.store.dispatch(new SetColourCommand({ pageIndex: 0, runId: fox.id, nextFill: red }));
    expect(runWith(s, FOX).fill).toEqual(red);
    s.store.undo();
    expect(runWith(s, FOX).fill).toEqual({ r: 0, g: 0, b: 0, a: 255 });
    s.store.redo();
    const saved = await saveAndReread(s);
    const reread = saved.runs.find((r) => r.text.includes('quick brown fox'))!;
    expect(reread.fill).toEqual(red);
    expect(saved.runs.find((r) => r.text.includes('Pack my box'))!.fill).toEqual({
      r: 0,
      g: 0,
      b: 0,
      a: 255,
    });
  });

  it('SetFontSize scales the run about its baseline, Undo restores it, the saved PDF has the size', async () => {
    const s = await open(SUBSET);
    const pack = runWith(s, PACK);
    s.store.dispatch(new SetFontSizeCommand({ pageIndex: 0, runId: pack.id, nextSize: 20 }));
    const big = runWith(s, PACK);
    expect(big.fontSize).toBe(20);
    expect(big.matrix.e).toBeCloseTo(pack.matrix.e, 3);
    expect(big.matrix.f).toBeCloseTo(pack.matrix.f, 3);
    s.store.undo();
    const back = runWith(s, PACK);
    expect(back.fontSize).toBe(12);
    expect(back.matrix.a).toBeCloseTo(pack.matrix.a, 6);
    s.store.redo();
    const saved = await saveAndReread(s);
    const reread = saved.runs.find((r) => r.text.includes('Pack my box'))!;
    expect(reread.fontSize).toBeCloseTo(20, 1);
    expect(reread.bounds.width).toBeGreaterThan(pack.bounds.width * 1.5);
  });

  it('SetTextOutline strokes the glyphs, clearing or Undo returns to fill only, the saved PDF keeps the outline', async () => {
    const s = await open(SUBSET);
    const fox = runWith(s, FOX);
    const blue = { r: 0, g: 0, b: 255, a: 255 };
    s.store.dispatch(
      new SetTextOutlineCommand({ pageIndex: 0, runId: fox.id, stroke: blue, width: 1 }),
    );
    let run = runWith(s, FOX);
    expect(run.renderMode).toBe(2);
    expect(run.stroke).toEqual(blue);
    expect(run.strokeWidth).toBe(1);
    s.store.undo();
    run = runWith(s, FOX);
    expect(run.renderMode).toBeUndefined();
    expect(run.stroke).toBeUndefined();
    s.store.redo();
    const saved = await saveAndReread(s);
    const reread = saved.runs.find((r) => r.text.includes('quick brown fox'))!;
    expect(reread.renderMode).toBe(2);
    expect(reread.stroke).toEqual(blue);
    expect(reread.strokeWidth).toBeCloseTo(1, 2);
  });

  it('SetTextOutline with no colour clears an outline', async () => {
    const s = await open(SUBSET);
    const fox = runWith(s, FOX);
    const blue = { r: 0, g: 0, b: 255, a: 255 };
    s.store.dispatch(
      new SetTextOutlineCommand({ pageIndex: 0, runId: fox.id, stroke: blue, width: 1 }),
    );
    s.store.dispatch(
      new SetTextOutlineCommand({ pageIndex: 0, runId: fox.id, stroke: null, width: 1 }),
    );
    expect(runWith(s, FOX).renderMode).toBeUndefined();
    const saved = await saveAndReread(s);
    const reread = saved.runs.find((r) => r.text.includes('quick brown fox'))!;
    expect(reread.renderMode).toBeUndefined();
    expect(reread.stroke).toBeUndefined();
  });

  it('SetFontFamily sets the family, Undo puts the document font back and saves it unchanged', async () => {
    const s = await open(SUBSET);
    const fox = runWith(s, FOX);
    s.store.dispatch(
      new SetFontFamilyCommand({ pageIndex: 0, runId: fox.id, nextFamily: 'Times-Roman' }),
    );
    expect(runWith(s, FOX).fontId).toMatch(/Times/);
    s.store.undo();
    expect(runWith(s, FOX).fontId).toBe(fox.fontId);
    // A change elsewhere forces a real rewrite: the undone run must still use its own font.
    const pack = runWith(s, PACK);
    s.store.dispatch(
      new SetColourCommand({
        pageIndex: 0,
        runId: pack.id,
        nextFill: { r: 1, g: 2, b: 3, a: 255 },
      }),
    );
    const saved = await saveAndReread(s);
    const reread = saved.runs.find((r) => r.text.includes('quick brown fox'))!;
    expect(reread.fontId).toMatch(/DejaVu ?Sans/);
    expect(reread.text).toBe(FOX);
  });

  it('SetFontFamily to a standard family persists in the saved PDF', async () => {
    const s = await open(SUBSET);
    const fox = runWith(s, FOX);
    s.store.dispatch(
      new SetFontFamilyCommand({ pageIndex: 0, runId: fox.id, nextFamily: 'Times-Roman' }),
    );
    const saved = await saveAndReread(s);
    expect(saved.text).toContain(FOX);
    // A standard face is not embedded: the saved page names it.
    expect(toLatin1(saved.bytes)).toMatch(/\/BaseFont\s*\/Times-Roman/);
  });

  it('DuplicateRun stamps a copy 12 pt right and down, Undo removes it, the saved PDF has both', async () => {
    const s = await open(SUBSET);
    const fox = runWith(s, FOX);
    const cmd = new DuplicateRunCommand({ pageIndex: 0, runId: fox.id });
    s.store.dispatch(cmd);
    const copy = runs(s).find((r) => r.id === cmd.insertedRunId)!;
    expect(copy.text).toBe(FOX);
    expect(copy.matrix.e).toBeCloseTo(fox.matrix.e + 12, 3);
    expect(copy.matrix.f).toBeCloseTo(fox.matrix.f - 12, 3);
    expect(runs(s)).toHaveLength(4);
    s.store.undo();
    expect(runs(s)).toHaveLength(3);
    expect(runs(s).some((r) => r.id === cmd.insertedRunId)).toBe(false);
    s.store.redo();
    const saved = await saveAndReread(s);
    expect(saved.text.split('quick brown fox').length - 1).toBe(2);
  });

  it('MoveTextRun moves the run, Undo moves it back, the saved PDF has it at the new place', async () => {
    const s = await open(SUBSET);
    const fox = runWith(s, FOX);
    s.store.dispatch(new MoveTextRunCommand({ pageIndex: 0, runId: fox.id, dx: 40, dy: -100 }));
    let run = runWith(s, FOX);
    expect(run.bounds.x).toBeCloseTo(fox.bounds.x + 40, 3);
    expect(run.bounds.y).toBeCloseTo(fox.bounds.y - 100, 3);
    s.store.undo();
    run = runWith(s, FOX);
    expect(run.bounds.x).toBeCloseTo(fox.bounds.x, 3);
    expect(run.bounds.y).toBeCloseTo(fox.bounds.y, 3);
    s.store.redo();
    const saved = await saveAndReread(s);
    const reread = saved.runs.find((r) => r.text.includes('quick brown fox'))!;
    expect(reread.bounds.x).toBeCloseTo(fox.bounds.x + 40, 0);
    expect(reread.bounds.y).toBeCloseTo(fox.bounds.y - 100, 0);
  });

  it('MergeRuns joins the selected runs into one paragraph, Undo splits them again', async () => {
    const s = await open(SUBSET);
    const fox = runWith(s, FOX);
    const pack = runWith(s, PACK);
    const cmd = new MergeRunsCommand({ pageIndex: 0, runIds: [pack.id, fox.id] });
    s.store.dispatch(cmd);
    expect(runs(s)).toHaveLength(2);
    // The topmost run represents the paragraph, its lines in reading order.
    expect(cmd.representativeRunId).toBe(fox.id);
    const merged = runs(s).find((r) => r.id === fox.id)!;
    expect(merged.text).toBe(`${FOX}\n${PACK}`);
    expect(merged.paragraphSlotCount).toBe(2);
    s.store.undo();
    expect(runs(s).map((r) => r.text)).toEqual([FOX, PACK, 'Bold headline text']);
    s.store.redo();
    // Editing the merged paragraph rewrites both lines and keeps them in the saved PDF.
    s.store.dispatch(
      new EditTextCommand({
        pageIndex: 0,
        runId: fox.id,
        nextText: `${FOX.replace('lazy dog', 'lazy cat')}\n${PACK}`,
      }),
    );
    const saved = await saveAndReread(s);
    expect(saved.text).toContain('lazy cat');
    expect(saved.text).toContain('Pack my box');
  });

  it('UngroupParagraph splits a paragraph into one run per line, Undo regroups it', async () => {
    const s = await open(PARAGRAPH);
    const para = runWith(s, 'First line of the body');
    expect(para.paragraphSlotCount).toBe(4);
    const cmd = new UngroupParagraphCommand({ pageIndex: 0, runId: para.id });
    s.store.dispatch(cmd);
    expect(cmd.resultRunIds).toHaveLength(4);
    // The first line stays on the paragraph's own run; the others are new runs.
    const ids = [para.id, ...cmd.resultRunIds.slice(1)];
    const lines = ids.map((id) => runs(s).find((r) => r.id === id)!);
    expect(lines.map((r) => r.text).join('\n')).toBe(para.text);
    expect(lines.map((r) => r.matrix.f)).toEqual(para.paragraphBaselines);
    s.store.undo();
    const regrouped = runs(s).filter((r) => r.text.length > 0);
    expect(regrouped).toHaveLength(2);
    expect(runWith(s, 'First line of the body').text).toBe(para.text);
    expect(runWith(s, 'First line of the body').paragraphSlotCount).toBe(4);
  });

  it('after UngroupParagraph a line edits on its own and the other lines save unchanged', async () => {
    const s = await open(PARAGRAPH);
    const para = runWith(s, 'First line of the body');
    const cmd = new UngroupParagraphCommand({ pageIndex: 0, runId: para.id });
    s.store.dispatch(cmd);
    const second = runs(s).find((r) => r.id === cmd.resultRunIds[1])!;
    expect(second.text).toBe(para.text.split('\n')[1]);
    s.store.dispatch(
      new EditTextCommand({ pageIndex: 0, runId: second.id, nextText: 'Replaced second line' }),
    );
    const saved = await saveAndReread(s);
    const firstLine = para.text.split('\n')[0]!;
    expect(saved.text).toContain('Replaced second line');
    expect(saved.text).not.toContain(second.text);
    expect(saved.text).toContain(firstLine);
  });

  for (const [mode, title] of [
    [
      'right',
      'AlignParagraphLines right lines up the right edges, Undo restores them, the saved PDF keeps them',
    ],
    [
      'center-h',
      'AlignParagraphLines center-h lines up the line centres, Undo restores them, the saved PDF keeps them',
    ],
    [
      'left',
      'AlignParagraphLines left lines up the left edges, Undo restores them, the saved PDF keeps them',
    ],
  ] as const) {
    it(title, async () => {
      const s = await open(PARAGRAPH);
      const para = runWith(s, 'First line of the body');
      if (mode === 'left') {
        // The sample is left-aligned already: push it right first, then back.
        s.store.dispatch(
          new AlignParagraphLinesCommand({ pageIndex: 0, runId: para.id, mode: 'right' }),
        );
      }
      const before = lineRights(s, para.id);
      const lefts = runWith(s, 'First line of the body').paragraphLineLefts!;
      s.store.dispatch(new AlignParagraphLinesCommand({ pageIndex: 0, runId: para.id, mode }));
      const run = s.doc.page(0).findRun(para.id)!;
      const rights = lineRights(s, para.id);
      const leftsAfter = run.paragraphLineSlots.map((sl) =>
        Math.min(...sl.mergedFromBounds.map((b) => b.x)),
      );
      if (mode === 'right') {
        for (const r of rights) expect(r).toBeCloseTo(Math.max(...before), 2);
      } else if (mode === 'left') {
        for (const l of leftsAfter) expect(l).toBeCloseTo(Math.min(...leftsAfter), 2);
      } else {
        const centres = rights.map((r, i) => (r + leftsAfter[i]!) / 2);
        for (const c of centres) expect(c).toBeCloseTo(centres[0]!, 2);
      }
      expect(rights).not.toEqual(before);
      s.store.undo();
      expect(lineRights(s, para.id)).toEqual(before);
      expect(runWith(s, 'First line of the body').paragraphLineLefts).toEqual(lefts);
      s.store.redo();
      const saved = await saveAndReread(s);
      // Every reread line starts where the command moved it.
      const savedLefts = saved.runs
        .filter((r) => r.fontSize < 15)
        .flatMap((r) => r.paragraphLineLefts ?? [r.bounds.x]);
      for (const l of leftsAfter) {
        expect(savedLefts.some((x) => Math.abs(x - l) < 1)).toBe(true);
      }
    });
  }

  it('ReflowWrap rewraps a line to a narrower width, Undo restores it, the saved PDF keeps the wrap', async () => {
    const s = await open(wordObjectsPdf());
    expect(runs(s)).toHaveLength(1);
    const line = runs(s)[0]!;
    expect(line.text).toBe(WORDS.join(' '));
    const width = 100;
    s.store.dispatch(new ReflowWrapCommand({ pageIndex: 0, runId: line.id, maxWidthPt: width }));
    const wrapped = runs(s)[0]!;
    expect(wrapped.paragraphSlotCount!).toBeGreaterThanOrEqual(3);
    expect(wrapped.bounds.width).toBeLessThanOrEqual(width + 1);
    expect(wrapped.text.split('\n').join(' ')).toBe(WORDS.join(' '));
    s.store.undo();
    const back = runs(s)[0]!;
    expect(back.text).toBe(line.text);
    expect(back.bounds).toEqual(line.bounds);
    s.store.redo();
    const saved = await saveAndReread(s);
    const baselines = new Set(saved.runs.flatMap((r) => r.paragraphBaselines ?? [r.matrix.f]));
    expect(baselines.size).toBe(wrapped.paragraphSlotCount);
    for (const r of saved.runs)
      expect(r.bounds.x + r.bounds.width).toBeLessThanOrEqual(72 + width + 1);
    for (const w of WORDS) expect(saved.text).toContain(w);
  });

  it('InsertText adds a new run at the point, Undo removes it, the saved PDF has the text', async () => {
    const s = await open(SUBSET);
    const cmd = new InsertTextCommand({ pageIndex: 0, x: 100, y: 400, text: 'New text' });
    s.store.dispatch(cmd);
    const added = runs(s).find((r) => r.id === cmd.insertedRunId)!;
    expect(added.text).toBe('New text');
    expect(added.matrix.e).toBeCloseTo(100, 3);
    expect(added.matrix.f).toBeCloseTo(400, 3);
    s.store.undo();
    expect(runs(s).some((r) => r.id === cmd.insertedRunId)).toBe(false);
    s.store.redo();
    const saved = await saveAndReread(s);
    expect(saved.text).toContain('New text');
    const reread = saved.runs.find((r) => r.text === 'New text')!;
    expect(reread.matrix.e).toBeCloseTo(100, 0);
    expect(reread.matrix.f).toBeCloseTo(400, 0);
  });

  it('EditText replaces the run text, Undo restores it, the saved PDF has the new text', async () => {
    const s = await open(SUBSET);
    const fox = runWith(s, FOX);
    s.store.dispatch(
      new EditTextCommand({ pageIndex: 0, runId: fox.id, nextText: FOX.toUpperCase() }),
    );
    expect(runWith(s, 'QUICK').text).toBe(FOX.toUpperCase());
    s.store.undo();
    expect(runWith(s, FOX).text).toBe(FOX);
    s.store.redo();
    const saved = await saveAndReread(s);
    expect(saved.text).toContain(FOX.toUpperCase());
    expect(saved.text).not.toContain(FOX);
  });
});
