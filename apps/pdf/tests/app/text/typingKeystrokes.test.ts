// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../../engine/helpers/pdfium';
import { documentStore } from '@/app/stores/documentStore';
import { currentDocumentBytes, editorStore, enterEditMode } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { pageTextObjectFonts } from '@/engine/pdfium/text';
import { setFallbackFontSource } from '@/engine/text/config';

// Typing in the editor commits the whole line after EVERY keystroke. This replays
// realistic keystroke sequences on a Chromium-made PDF (one text object per glyph, a
// word's trailing space inside its last glyph's object) and checks the saved file with
// Poppler, a different PDF engine: text, word gaps, untouched words, fonts.
const FIXTURE = new Uint8Array(readFileSync('tests/fixtures/chromium-subset.pdf'));
// First line of the lede on page 1. Glyphs from the fallback font (a capital the
// subset lacks) report a slightly different box top, hence the range.
const LINE_Y = /yMin="(24\d|25[0-5])\.\d+"/;
const lede = () =>
  editorStore
    .document!.page(0)
    .runs.find((r) => r.text.includes('propose a') || r.text.includes('propose '))!;

interface Word {
  text: string;
  x0: number;
  x1: number;
}
/**
 * Words as a reader sees them: Poppler's boxes, with pieces that touch (a gap under
 * 1pt, e.g. "identit" + a freshly emitted "yies") joined, since -bbox splits words at
 * text-object boundaries even when nothing separates them on the page.
 */
function lineWords(bytes: Uint8Array): Word[] {
  const bbox = execFileSync('pdftotext', ['-bbox', '-f', '1', '-l', '1', '-', '-'], {
    input: bytes,
  }).toString();
  const pieces = [
    ...bbox.matchAll(/<word xMin="([\d.]+)" (yMin="[\d.]+") xMax="([\d.]+)"[^>]*>([^<]*)<\/word>/g),
  ]
    .filter((m) => LINE_Y.test(m[2]!))
    .map((m) => ({ text: m[4]!.replace(/&amp;/g, '&'), x0: +m[1]!, x1: +m[3]! }));
  const words: Word[] = [];
  for (const p of pieces) {
    const last = words[words.length - 1];
    if (last && p.x0 - last.x1 < 1) Object.assign(last, { text: last.text + p.text, x1: p.x1 });
    else words.push({ ...p });
  }
  return words;
}

/** Run text after each keystroke: delete `del` chars at `at` (one Backspace each), then type `typed`. */
function keystrokes(base: string, at: number, del: number, typed: string): string[] {
  const out: string[] = [];
  for (let d = 1; d <= del; d++) out.push(base.slice(0, at + del - d) + base.slice(at + del));
  const kept = base.slice(0, at) + base.slice(at + del);
  for (let i = 1; i <= typed.length; i++)
    out.push(kept.slice(0, at) + typed.slice(0, i) + kept.slice(at));
  return out;
}

const hasPoppler = (() => {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

let original: Word[] = [];
beforeEach(async () => {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
  await documentStore.getState().openBytes({ name: 'chromium.pdf', bytes: FIXTURE });
  await enterEditMode();
  readPage(editorStore, 0);
  original = lineWords(FIXTURE);
});
afterEach(() => documentStore.getState().close());

type Case = [name: string, find: string, offset: number, del: number, typed: string];
const CASES: Case[] = [
  ['insert a word after a word', 'propose', 7, 0, ' clearly'],
  ['replace a word', 'complete', 0, 8, 'full'],
  ['lengthen a word', 'identity', 8, 0, 'ies'],
  ['type a phrase with spaces', 'a new', 1, 0, ' brand'],
  ['delete a word with Backspace', 'complete ', 0, 9, ''],
  ['join two words', 'a complete', 1, 1, ''],
  ['prepend at the line start', 'We', 0, 0, 'Now '],
  ['double letters', 'printed', 7, 0, ' well'],
];

describe.skipIf(!hasPoppler)('typing keystroke by keystroke keeps text, spacing and fonts', () => {
  it.each(CASES)('%s', async (_name, find, offset, del, typed) => {
    const base = lede().text;
    const at = base.indexOf(find) + offset;
    for (const next of keystrokes(base, at, del, typed)) {
      editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: lede().id, nextText: next }));
    }
    const expected = lede().text.split('\n')[0]!;
    const bytes = (await currentDocumentBytes())!;
    const words = lineWords(bytes);

    // 1. Another engine reads exactly the text the editor holds (no lost space, no wrong glyph).
    expect(words.map((w) => w.text).join(' ')).toBe(expected.trim().split(/\s+/).join(' '));

    // 2. Every gap between words is a normal single space (no swallowed or doubled spaces).
    const gaps = words.slice(1).map((w, i) => w.x0 - words[i]!.x1);
    const normal = original
      .slice(1)
      .map((w, i) => w.x0 - original[i]!.x1)
      .sort((a, b) => a - b)[Math.floor(original.length / 2)]!;
    for (const [i, gap] of gaps.entries()) {
      expect(gap, `gap before "${words[i + 1]!.text}"`).toBeGreaterThan(normal * 0.5);
      expect(gap, `gap before "${words[i + 1]!.text}"`).toBeLessThan(normal * 1.8);
    }

    // 3. Words before the edit stay exactly where they were.
    const editedWord =
      base.slice(0, at).trim().split(/\s+/).length -
      (/\s$/.test(base.slice(0, at)) || at === 0 ? 0 : 1);
    for (let i = 0; i < Math.min(editedWord, words.length); i++) {
      expect(Math.abs(words[i]!.x0 - original[i]!.x0), `"${words[i]!.text}" moved`).toBeLessThan(
        0.3,
      );
    }

    // 4. Only the document's own embedded subset fonts.
    const doc = await PdfDocument.open(bytes);
    expect(
      pageTextObjectFonts(doc, 0)
        .filter((f) => !f.embedded)
        .map((f) => f.baseFont),
    ).toEqual([]);
    doc.dispose();
  });
});

describe.skipIf(!hasPoppler)('undo and redo of typed edits restore the page exactly', () => {
  const layout = (bytes: Uint8Array) =>
    lineWords(bytes)
      .map((w) => `${w.text}@${w.x0.toFixed(2)}`)
      .join(' ');
  it.each(CASES)('%s', async (_name, find, offset, del, typed) => {
    const original = layout(FIXTURE);
    const base = lede().text;
    const at = base.indexOf(find) + offset;
    for (const next of keystrokes(base, at, del, typed)) {
      editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: lede().id, nextText: next }));
    }
    const edited = layout((await currentDocumentBytes())!);
    const editedText = lede().text;

    editorStore.undo(); // the typing burst is one undo step
    expect(lede().text).toBe(base);
    expect(layout((await currentDocumentBytes())!)).toBe(original);

    // Redo re-plans the same keystrokes: same words, positions within a point.
    editorStore.redo();
    expect(lede().text).toBe(editedText);
    const redone = lineWords((await currentDocumentBytes())!);
    const editedWords = edited
      .split(' ')
      .map((w) => ({ text: w.slice(0, w.lastIndexOf('@')), x0: +w.slice(w.lastIndexOf('@') + 1) }));
    expect(redone.map((w) => w.text)).toEqual(editedWords.map((w) => w.text));
    for (const [i, w] of redone.entries())
      expect(Math.abs(w.x0 - editedWords[i]!.x0), `"${w.text}" after redo`).toBeLessThan(1);

    editorStore.undo();
    expect(layout((await currentDocumentBytes())!)).toBe(original);
    const doc = await PdfDocument.open((await currentDocumentBytes())!);
    expect(new Set(pageTextObjectFonts(doc, 0).map((f) => f.baseFont))).toEqual(
      new Set(pageTextObjectFonts(await PdfDocument.open(FIXTURE), 0).map((f) => f.baseFont)),
    );
    doc.dispose();
  });
});
