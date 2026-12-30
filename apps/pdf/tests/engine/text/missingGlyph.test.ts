// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, Letters a font lacks.
import { afterEach, expect, it } from 'vitest';
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import {
  lacksGlyph,
  numbersItsLetters,
  readsAsCode,
  resetMissingGlyphs,
} from '@/engine/text/util/missing-glyph';

afterEach(resetMissingGlyphs);

/** A font drawing `shapes[character]` (one point), nothing for a character without a shape. */
function font(shapes: Record<string, number>, programBytes = 1000): WrappedPdfiumModule {
  const memory = new Map<number, number>();
  return {
    pdfium: {
      wasmExports: { malloc: () => 8, free: () => {} },
      getValue: (at: number) => memory.get(at) ?? 0,
    },
    FPDFFont_GetGlyphPath: (_: number, char: number) => shapes[String.fromCodePoint(char)] ?? 0,
    FPDFGlyphPath_CountGlyphSegments: () => 1,
    FPDFGlyphPath_GetGlyphPathSegment: (shape: number) => shape,
    FPDFPathSegment_GetPoint: (shape: number, x: number, y: number) => {
      memory.set(x, shape).set(y, 0);
      return true;
    },
    FPDFFont_GetIsEmbedded: () => 1,
    FPDFFont_GetFontData: (_font: number, _buffer: number, _length: number, size: number) => {
      memory.set(size, programBytes);
      return true;
    },
  } as unknown as WrappedPdfiumModule;
}

const shapesOf = (same: string, shape: number) =>
  Object.fromEntries([...same].map((char) => [char, shape]));

it('the outline that many characters share is .notdef, whatever U+0000 draws (Word, Calibri)', () => {
  const m = font({ ...shapesOf('#$%&*z7Qq', 99), ...shapesOf('Il', 5), a: 1, b: 2 });
  expect([...'zQ7'].map((ch) => lacksGlyph(m, 1, ch))).toEqual([true, true, true]);
  expect([...'Ilab'].map((ch) => lacksGlyph(m, 1, ch))).toEqual([false, false, false, false]);
});

it('a letter that draws nothing is missing, but not in a Type 3 font, and a joiner never is', () => {
  expect(lacksGlyph(font({ a: 1 }), 1, 'ś')).toBe(true);
  expect(lacksGlyph(font({ a: 1 }), 1, '\u200D')).toBe(false);
  expect(lacksGlyph(font({}, 0), 2, 'a')).toBe(false);
});

it('a font numbers its letters when one ASCII letter reads as another character', () => {
  const ascii = Array.from({ length: 128 }, (_, code) => String.fromCharCode(code));
  expect(numbersItsLetters(ascii.map((ch) => `${ch} `))).toBe(false);
  // TeX's own encodings move signs, and small capitals read as capitals
  expect(numbersItsLetters(ascii.map((ch) => (ch === '<' ? '¡' : ch.toUpperCase())))).toBe(false);
  expect(numbersItsLetters(ascii.map((ch) => (ch === 'C' ? 'ढ' : ch)))).toBe(true);
});

it('a glyph without text reads as its code in a Mac or a Windows font, above ASCII too', () => {
  expect([readsAsCode('C', 0x43), readsAsCode('é', 0x8e), readsAsCode('é', 0xe9)]).toEqual([
    true,
    true,
    true,
  ]);
  expect([readsAsCode('’', 0x92), readsAsCode('’', 0xd5)]).toEqual([true, true]);
  // glyph 432 of a composite font, not the degree sign's code 176
  expect(readsAsCode('°', 432)).toBe(false);
  expect([readsAsCode('é', 0x43), readsAsCode('र्थी', 0x8e)]).toEqual([false, false]);
});
