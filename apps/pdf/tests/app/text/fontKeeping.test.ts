// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import '../../engine/helpers/pdfium';
import { documentStore } from '@/app/stores/documentStore';
import { currentDocumentBytes, editorStore, enterEditMode } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { pageTextObjectFonts } from '@/engine/pdfium/text';
import { readObjTexts } from '@/engine/text/commands/editTextHelpers';
import { setFallbackFontSource } from '@/engine/text/config';
import { familyOf } from '@/engine/text/util/fontFamily';

// Typing into a line must not change its font. Each case types keystroke by
// keystroke (the editor commits the whole line after every key) into documents
// from different producers, then lists every text object drawn in a font the
// original page did not use: only letters the embedded subset truly lacks may
// appear there, one by one, never whole words or lines.
const FIXTURES = {
  chromium: 'tests/fixtures/chromium-subset.pdf',
  libreoffice: 'tests/fixtures/libreoffice-mixed.pdf',
  ghostscript: 'tests/fixtures/ghostscript-chromium.pdf',
  lo: 'tests/fixtures/subset-fonts.pdf',
  accents: 'tests/fixtures/chromium-accents.pdf',
  // simple fonts without /ToUnicode, as Word writes them too
  cairo: 'tests/fixtures/cairo-noto.pdf',
};

const hasPoppler = (() => {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

async function open(path: string) {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
  const bytes = new Uint8Array(readFileSync(path));
  await documentStore.getState().openBytes({ name: 'doc.pdf', bytes });
  await enterEditMode();
  readPage(editorStore, 0);
  return bytes;
}
afterEach(() => documentStore.getState().close());

const run = (startsWith: string) =>
  editorStore.document!.page(0).runs.find((r) => r.text.startsWith(startsWith))!;

/** Type `typed` at `at` in the run, one keystroke at a time. */
function type(startsWith: string, at: number, typed: string): string {
  const { id, text: base } = run(startsWith);
  for (let i = 1; i <= typed.length; i++) {
    editorStore.dispatch(
      new EditTextCommand({
        pageIndex: 0,
        runId: id,
        nextText: base.slice(0, at) + typed.slice(0, i) + base.slice(at),
      }),
    );
  }
  return base.slice(0, at) + typed + base.slice(at);
}

/** Text of every object drawn in a font the original page does not use. */
async function substituted(original: Uint8Array, edited: Uint8Array): Promise<string[]> {
  const before = await PdfDocument.open(original);
  const known = new Set(pageTextObjectFonts(before, 0).map((f) => f.baseFont));
  before.dispose();
  const doc = await PdfDocument.open(edited);
  const m = doc.m;
  const page = doc.page(0);
  const fonts = pageTextObjectFonts(doc, 0);
  const ptrs: number[] = [];
  let k = 0;
  for (let i = 0; i < m.FPDFPage_CountObjects(page); i++) {
    const obj = m.FPDFPage_GetObject(page, i);
    if (m.FPDFPageObj_GetType(obj) !== 1 || !m.FPDFTextObj_GetFont(obj)) continue;
    if (!known.has(fonts[k++]!.baseFont)) ptrs.push(obj);
  }
  const texts = readObjTexts(m as never, page, ptrs).map((t) => (t ?? '').trim());
  doc.dispose();
  return texts;
}

/** Poppler's words on the line whose text contains `probe`, with their left edges. */
function lineWords(bytes: Uint8Array, probe: string): Array<{ text: string; x0: number }> {
  const bbox = execFileSync('pdftotext', ['-bbox', '-f', '1', '-l', '1', '-', '-'], {
    input: bytes,
  }).toString();
  const words = [
    ...bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>([^<]*)<\/word>/g),
  ].map((w) => ({
    text: w[3]!.replace(/&amp;/g, '&'),
    x0: +w[1]!,
    y: Math.round(+w[2]!),
  }));
  const y = words.find((w) => w.text === probe)!.y;
  return words.filter((w) => Math.abs(w.y - y) <= 1).map(({ text, x0 }) => ({ text, x0 }));
}

describe.skipIf(!hasPoppler)('typing keeps the embedded font', () => {
  it('ligature-only subset: words with "ffi", "ff", "fl" keep the font, a lone "f" alone is substituted', async () => {
    const original = await open(FIXTURES.libreoffice);
    const line = 'Kerning check';
    const at = run(line).text.indexOf('affinity') + 4; // "affi|nity"
    const typed = type(line, at, 'af');
    const edited = (await currentDocumentBytes())!;
    const words = lineWords(edited, 'Kerning');
    expect(words.map((w) => w.text).join(' ')).toBe(typed.trim());
    // The subset has no lone "f": only that letter may be drawn by another font.
    expect(await substituted(original, edited)).toEqual(['f']);
    // Words before the edit stay put: no re-layout, no widened gaps.
    const before = lineWords(original, 'Kerning');
    for (const w of ['Kerning', 'check:', 'AVAT', 'Toyota', 'WAVE,', 'office']) {
      expect(
        Math.abs(words.find((x) => x.text === w)!.x0 - before.find((x) => x.text === w)!.x0),
        w,
      ).toBeLessThan(0.5);
    }
  });

  it('a letter the subset lacks changes only that letter, not the line', async () => {
    const original = await open(FIXTURES.libreoffice);
    const line = 'Kerning check';
    type(line, run(line).text.indexOf('Toyota') + 6, 'z');
    expect(await substituted(original, (await currentDocumentBytes())!)).toEqual(['z']);
  });

  it('a line mixing bold, regular and italic keeps each style', async () => {
    const original = await open(FIXTURES.libreoffice);
    const line = 'Bold heading';
    type(line, run(line).text.indexOf('followed') + 4, 'o');
    const edited = (await currentDocumentBytes())!;
    expect(await substituted(original, edited)).toEqual([]);
    const doc = await PdfDocument.open(edited);
    const fonts = new Set(pageTextObjectFonts(doc, 0).map((f) => f.baseFont));
    doc.dispose();
    for (const f of ['DejaVuSans-Bold', 'DejaVuSans', 'DejaVuSans-Oblique']) {
      expect(fonts.has(f), f).toBe(true);
    }
    // The edited word starts where it did.
    const at = (b: Uint8Array, w: string) => lineWords(b, 'Bold').find((x) => x.text === w)!.x0;
    expect(Math.abs(at(edited, 'folloowed') - at(original, 'followed'))).toBeLessThan(0.1);
  });

  it('typing a letter in front of the same letter keeps the font (Chromium, one object per glyph)', async () => {
    const original = await open(FIXTURES.chromium);
    const line = 'Tidewater Print Co., 18';
    type(line, run(line).text.indexOf('Harbourside') + 5, 'u'); // "Harbo|urside"
    expect(await substituted(original, (await currentDocumentBytes())!)).toEqual([]);
  });

  // Every multi-word run of each document: a letter the run already uses, typed into
  // its longest word, one and two keystrokes. Nothing may leave the embedded fonts.
  for (const [name, path] of Object.entries(FIXTURES)) {
    it(`${name}: letters the line already uses never change its font`, async () => {
      const original = await open(path);
      const runs = editorStore
        .document!.page(0)
        .runs.filter((r) => /\p{L}{3,}/u.test(r.text) && !/[ﬀ-ﬄ]/u.test(r.text))
        .slice(0, 12)
        .map((r) => r.text);
      documentStore.getState().close();
      const failures: string[] = [];
      for (const text of runs) {
        const word = [...text.matchAll(/\p{L}{3,}/gu)].sort(
          (a, b) => b[0].length - a[0].length,
        )[0]!;
        const at = word.index! + Math.floor(word[0].length / 2);
        for (const typed of [text[at]!, text.slice(word.index!, word.index! + 2)]) {
          await open(path);
          type(text, at, typed);
          const bad = await substituted(original, (await currentDocumentBytes())!);
          // A letter shown on the page only inside a ligature is not in the subset.
          const allowed = name === 'libreoffice' ? ['f'] : [];
          if (bad.some((t) => !allowed.includes(t)))
            failures.push(
              `${JSON.stringify(text.slice(0, 30))} +${JSON.stringify(typed)}: ${JSON.stringify(bad)}`,
            );
          documentStore.getState().close();
        }
      }
      expect(failures).toEqual([]);
    }, 60_000); // dozens of open/type/save cycles
  }
});

// docs/spec/fonts.md, Letters a font lacks. Each subset has the typed letters' codes, or
// PDFium reads them so, but draws something else there.
describe.skipIf(!hasPoppler)('a letter the font only seems to have', () => {
  it.each([
    // Glyph 0x43 of this Identity-H font is the accent of "è"; its "a" is only a part of "à".
    ['Chrome', FIXTURES.accents, 'Modèle', ' Contrat', 'Cna'],
    // LibreOffice numbers the glyphs 1, 2, 3…: 0x37 ("7") is a part of "र्थी" that has no text.
    ['LibreOffice', 'tests/fixtures/libreoffice-hindi.pdf', 'उसने', ' 7G', '7G'],
  ])('%s: is drawn by another font', async (_, source, line, typed, lacking) => {
    const original = await open(source);
    const whole = type(line, run(line).text.length, typed);
    const edited = (await currentDocumentBytes())!;
    const saved = execFileSync('pdftotext', ['-raw', '-', '-'], { input: edited }).toString();
    const letters = (text: string) => text.normalize('NFKC').replace(/\s+/g, '');
    expect(letters(saved)).toContain(letters(whole));
    expect((await substituted(original, edited)).join('')).toBe(lacking);
  });

  // Chrome's fonts say "Liberation Sans" of themselves, and only /BaseFont that this one is bold.
  it('in a bold line is drawn bold', async () => {
    await open(FIXTURES.accents);
    expect(familyOf(run('Modèle').fontId)).toBe('Liberation Sans Bold');
    expect(familyOf(run('Le client').fontId)).toBe('Liberation Sans');
    type('Modèle', run('Modèle').text.length, ' Contrat');
    const doc = await PdfDocument.open((await currentDocumentBytes())!);
    const fonts = pageTextObjectFonts(doc, 0).map((font) => font.baseFont);
    doc.dispose();
    expect(fonts).toContain('Helvetica-Bold');
    expect(fonts).not.toContain('Helvetica');
  });
});

describe.skipIf(!hasPoppler)('spaces drawn over each other', () => {
  // LibreOffice ends "Bold heading text " with a space and starts " followed by"
  // with one, drawn on top of each other: the editor shows the one space the page has.
  it('reads one space, and deleting it joins the words on the page', async () => {
    await open(FIXTURES.libreoffice);
    const line = run('Bold heading');
    expect(line.text).toContain('text followed');
    const at = line.text.indexOf('text followed') + 4;
    editorStore.dispatch(
      new EditTextCommand({
        pageIndex: 0,
        runId: line.id,
        nextText: line.text.slice(0, at) + line.text.slice(at + 1),
      }),
    );
    const words = lineWords((await currentDocumentBytes())!, 'Bold');
    expect(words.map((w) => w.text)).toContain('textfollowed');
  });
});
