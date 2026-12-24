// SPDX-License-Identifier: Apache-2.0
/**
 * Invisible text in any script without a font program for it (docs/spec/editors/pdf.md, OCR): a
 * TrueType font whose one glyph is empty and 1 em wide, addressed by UTF-16 unit, whose
 * ToUnicode map says that each code is itself. Tesseract's own PDFs do the same.
 */
import { bidiRuns } from '@gladoffice/pdf-text/shaping';
import type { PdfDocument } from '../pdfium/document';
import { free, heapU8, withAlloc, writeBytes } from '../pdfium/memory';
import { setCharcodesOn } from '../text/charcode/charcodeRegistry';

const TO_UNICODE = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
1 beginbfrange
<0000> <FFFF> <0000>
endbfrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;

const zeros = (count: number) => Array<number>(count).fill(0);

/** The big-endian 16-bit words of each table, in the order of their tags. */
const TABLES: [string, number[]][] = [
  ['glyf', zeros(2)],
  // version, revision, checksum, magic, flags, 1000 units, dates, box, style, short loca
  ['head', [1, 0, 1, 0, 0, 0, 0x5f0f, 0x3cf5, 0, 1000, ...zeros(10), 1000, 1000, 0, 8, 2, 0, 0]],
  ['hhea', [1, 0, 1000, 0, 0, 1000, ...zeros(11), 1]],
  ['hmtx', [1000, 0]],
  ['loca', zeros(2)],
  ['maxp', [1, 0, 1, ...zeros(13)]],
];

function program(): Uint8Array {
  const data: number[] = [];
  const directory = TABLES.flatMap(([tag, words]) => {
    const at = 12 + 16 * TABLES.length + 2 * data.length;
    data.push(...words, ...zeros(words.length % 2));
    const [a, b, c, d] = [...tag].map((ch) => ch.charCodeAt(0)) as [number, number, number, number];
    return [a * 256 + b, c * 256 + d, 0, 0, 0, at, 0, words.length * 2];
  });
  const words = [1, 0, TABLES.length, 64, 2, 32, ...directory, ...data];
  return Uint8Array.from(words.flatMap((word) => [word >> 8, word & 255]));
}

/** An invisible text object that reads as `text`, its left end at 0, and its width. */
export function glyphlessText(
  doc: PdfDocument,
  text: string,
  size: number,
): { obj: number; width: number } {
  const m = doc.m;
  const font = doc.font('glyphless', () => {
    const bytes = program();
    const ptr = writeBytes(m, bytes);
    try {
      return withAlloc(m, 2, (map) => {
        heapU8(m).fill(0, map, map + 2);
        return m.FPDFText_LoadCidType2Font(doc.handle, ptr, bytes.length, TO_UNICODE, map, 2);
      });
    } finally {
      free(m, ptr);
    }
  });
  const obj = font && m.FPDFPageObj_CreateTextObj(doc.handle, font, size);
  // readers expect the letters of a page from left to right, whatever the script
  const codes = bidiRuns(text).flatMap(({ start, end, direction }) => {
    const run = Array.from({ length: end - start }, (_, i) => text.charCodeAt(start + i));
    return direction === 'rtl' ? run.reverse() : run;
  });
  if (!obj || !setCharcodesOn(m, obj, codes)) throw new Error('Cannot write the recognized text');
  return { obj, width: codes.length * size };
}
