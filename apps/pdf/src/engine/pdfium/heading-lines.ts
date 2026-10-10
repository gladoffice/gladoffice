// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from './document';
import { withTextPage } from './text';
import { pageToDevice } from './coords';
import { readF64, withAlloc } from './memory';

export interface HeadingLine {
  pageIndex: number;
  text: string;
  /** Dominant font size weighted by non-whitespace characters. */
  size: number;
  /** Baseline and left edge in PDF user space. */
  y: number;
  x: number;
  /** Displayed top edge at scale 1, including the page rotation/crop. */
  top: number;
  pageHeight: number;
}
export interface HeadingPage {
  lines: HeadingLine[];
  characters: number;
}
const MAX_CHARACTERS = 20000;

/** Extract only the bounded text/geometry needed for navigation; no editor session. */
export function readHeadingLines(
  doc: PdfDocument,
  pageIndex: number,
  limit = MAX_CHARACTERS,
): HeadingPage {
  const info = doc.pageInfo(pageIndex);
  const origin = pageToDevice(doc, pageIndex, 0, 0, 1);
  const basisX = pageToDevice(doc, pageIndex, 1000, 0, 1);
  const basisY = pageToDevice(doc, pageIndex, 0, 1000, 1);
  const displayY = (x: number, y: number) =>
    origin.y + ((basisX.y - origin.y) * x) / 1000 + ((basisY.y - origin.y) * y) / 1000;
  const m = doc.m;
  return withTextPage(doc, pageIndex, (textPage) =>
    withAlloc(m, 48, (ptr) => {
      const count = Math.min(
        m.FPDFText_CountChars(textPage),
        MAX_CHARACTERS,
        Math.max(0, Math.floor(limit)),
      );
      const lines: HeadingLine[] = [];
      let text = '',
        x = 0,
        y = 0,
        top = Infinity,
        lastRight = 0;
      const weights = new Map<number, number>();
      const flush = () => {
        const normalized = text.replace(/\s+/g, ' ').trim();
        if (normalized && weights.size) {
          const size = [...weights].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]![0];
          lines.push({
            pageIndex,
            text: normalized,
            size,
            x,
            y,
            top: Math.max(0, top),
            pageHeight: info.height,
          });
        }
        text = '';
        weights.clear();
        top = Infinity;
      };
      for (let index = 0; index < count; index++) {
        const unicode = m.FPDFText_GetUnicode(textPage, index);
        if (!unicode || unicode > 0x10ffff) continue;
        const character = String.fromCodePoint(unicode);
        if (character === '\r' || character === '\n') {
          flush();
          continue;
        }
        const size = Math.round(m.FPDFText_GetFontSize(textPage, index) * 2) / 2;
        if (!Number.isFinite(size) || size <= 0) continue;
        // Text rotated relative to its page is decoration; page /Rotate is handled above.
        if (Math.abs(m.FPDFText_GetCharAngle(textPage, index)) > 0.01) {
          flush();
          continue;
        }
        if (!m.FPDFText_GetCharOrigin(textPage, index, ptr, ptr + 8)) continue;
        const charX = readF64(m, ptr),
          charY = readF64(m, ptr + 8);
        if (text && (Math.abs(charY - y) > Math.max(1, size * 0.3) || charX < x - size)) flush();
        if (!text) {
          x = charX;
          y = charY;
        }
        if (text && charX - lastRight > size * 0.2 && !/\s$/.test(text) && !/\s/.test(character))
          text += ' ';
        text += character;
        if (character.trim()) weights.set(size, (weights.get(size) ?? 0) + 1);
        if (m.FPDFText_GetCharBox(textPage, index, ptr + 16, ptr + 24, ptr + 32, ptr + 40)) {
          const left = readF64(m, ptr + 16),
            right = readF64(m, ptr + 24),
            bottom = readF64(m, ptr + 32),
            upper = readF64(m, ptr + 40);
          lastRight = right;
          top = Math.min(
            top,
            displayY(left, bottom),
            displayY(left, upper),
            displayY(right, bottom),
            displayY(right, upper),
          );
        } else {
          lastRight = charX;
          top = Math.min(top, displayY(charX, charY));
        }
      }
      flush();
      return { lines, characters: count };
    }),
  );
}
