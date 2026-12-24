// SPDX-License-Identifier: Apache-2.0
// A word redacted on a scan is gone from the picture, not only from the layer of recognized
// text (docs/spec/editors/pdf.md, What redaction and Remove metadata take out). The scans are
// made here, so it is known which pixel belongs to which word.
import { expect, it } from 'vitest';
import './helpers/pdfium';
import { addInvisibleText } from '@/engine/ocr/textLayer';
import { redactExactText } from '@/engine/pdfdoc/page-tools-redaction';
import { PdfDocument } from '@/engine/pdfium/document';
import { applyRedactions, markTextRedaction, redactionRects } from '@/engine/pdfium/redact';
import { renderPage } from '@/engine/pdfium/render';
import { extractPageText } from '@/engine/pdfium/text';
import { buildClassicPdf, streamBody } from './text/pdfFixtures';

const PAGE = 300;
const SCALE = 3;
const EM = 16;
const LEADING = 21;
const LINES = [
  'Mister summer 1984',
  '合同编号 王小明 公开内容',
  'Договор снова Публично',
  'again Smithy copy',
];
const SECRETS = ['summer', '王小明', 'снова', 'Smithy', '1984'];

interface Ink {
  word: number;
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/** The ink of one letter as a bar of its width and height, in em. */
function letterInk(ch: string): { advance: number; bottom: number; top: number } {
  if (/[一-鿿]/.test(ch)) return { advance: 1, bottom: -0.12, top: 0.85 };
  return {
    advance: /[mwюш]/.test(ch) ? 0.95 : /[ilt]/.test(ch) ? 0.32 : 0.6,
    bottom: /[gpyq]/.test(ch) ? -0.22 : 0,
    top: /[A-Z0-9bdfhkltiДИП]/.test(ch) ? 0.73 : 0.55,
  };
}

const said: { text: string; x: number; y: number; width: number }[] = [];
const inks: Ink[] = [];
LINES.forEach((line, k) => {
  let x = 40;
  const y = 190 - k * LEADING;
  for (const text of line.split(' ')) {
    const start = x;
    for (const ch of text) {
      const { advance, bottom, top } = letterInk(ch);
      const ink = { left: x + 0.04 * EM, right: x + (advance - 0.04) * EM };
      inks.push({ word: said.length, ...ink, bottom: y + bottom * EM, top: y + top * EM });
      x += advance * EM;
    }
    said.push({ text, x: start, y, width: x - start });
    x += 0.3 * EM;
  }
});

/** Turned by `degrees` against the clock, about the middle of the page. */
function turn(degrees: number, x: number, y: number): [number, number] {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const [u, v] = [x - PAGE / 2, y - PAGE / 2];
  return [PAGE / 2 + u * c - v * s, PAGE / 2 + u * s + v * c];
}

/** The word printed at each pixel of the page, or -1. */
function print(degrees: number): Int8Array {
  const size = PAGE * SCALE;
  return Int8Array.from({ length: size * size }, (_, i) => {
    const at = [((i % size) + 0.5) / SCALE, PAGE - (Math.floor(i / size) + 0.5) / SCALE] as const;
    const [x, y] = turn(-degrees, ...at);
    return inks.find((k) => x > k.left && x < k.right && y > k.bottom && y < k.top)?.word ?? -1;
  });
}

const hex = (text: string) =>
  Array.from(text, (ch) => ch.charCodeAt(0).toString(16).padStart(4, '0')).join('');

/** What Tesseract writes over a word: letters of half an em, stretched to its width. */
function recognized(degrees: number): string {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const words = said.map(({ text, x, y, width }) => {
    const [e, f] = turn(degrees, x, y);
    const stretch = (100 * width) / (text.length * EM * 0.5);
    return `${[c, s, -s, c, e, f].map((n) => n.toFixed(5)).join(' ')} Tm ${stretch.toFixed(3)} Tz <${hex(`${text} `)}> Tj`;
  });
  return `BT 3 Tr /F1 ${EM} Tf ${words.join(' ')} ET`;
}

const TO_UNICODE =
  '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0000> <FFFF> <0000> endbfrange endcmap end end';

/** A page that is one blue picture of the print, with `layer` drawn over it. */
function scan(printed: Int8Array, layer = '', side = PAGE): Uint8Array {
  const pixels = Array.from(printed, (word) => (word < 0 ? '\xff\xff\xff' : '\0\0\xff')).join('');
  const size = PAGE * SCALE;
  return buildClassicPdf(
    [
      { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
      { num: 2, body: `<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 ${PAGE} ${PAGE}] >>` },
      {
        num: 3,
        body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /XObject << /Im 5 0 R >> /Font << /F1 6 0 R >> >> >>',
      },
      { num: 4, body: streamBody('', `q ${side} 0 0 ${side} 0 0 cm /Im Do Q ${layer}`) },
      {
        num: 5,
        body: streamBody(
          `/Type /XObject /Subtype /Image /Width ${size} /Height ${size} /ColorSpace /DeviceRGB /BitsPerComponent 8`,
          pixels,
        ),
      },
      {
        num: 6,
        body: '<< /Type /Font /Subtype /Type0 /BaseFont /GlyphLessFont /Encoding /Identity-H /DescendantFonts [7 0 R] /ToUnicode 9 0 R >>',
      },
      {
        num: 7,
        body: '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /GlyphLessFont /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 8 0 R /DW 500 >>',
      },
      {
        num: 8,
        body: '<< /Type /FontDescriptor /FontName /GlyphLessFont /Flags 5 /FontBBox [0 0 500 1000] /ItalicAngle 0 /Ascent 1000 /Descent -1 /CapHeight 1000 /StemV 80 >>',
      },
      { num: 9, body: streamBody('', TO_UNICODE) },
    ],
    1,
  );
}

/** The app's own layer: every word in the box around its print, as the recognizer sees it. */
async function withOwnLayer(degrees: number): Promise<Uint8Array> {
  const doc = await PdfDocument.open(scan(print(degrees)));
  // the app recognizes a page on its side or head turned upright
  const rotation = (Math.floor(degrees / 90) % 4) as 0 | 1 | 2;
  const slant = degrees - rotation * 90;
  const boxes = said.map(({ text }, word) => {
    const corners = inks
      .filter((ink) => ink.word === word)
      .flatMap(({ left, right, bottom, top }) =>
        [left, right].flatMap((x) => [bottom, top].map((y) => turn(slant, x, y))),
      );
    const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => PAGE - y)];
    return {
      text,
      x0: Math.min(...xs),
      x1: Math.max(...xs),
      y0: Math.min(...ys),
      y1: Math.max(...ys),
      confidence: 100,
    };
  });
  addInvisibleText(doc, 0, boxes, { width: PAGE, height: PAGE, rotation });
  const bytes = doc.save();
  doc.dispose();
  return bytes;
}

/** How much of each word's print can still be seen, 0 to 1. */
function seen(doc: PdfDocument, printed: Int8Array): number[] {
  const { data } = renderPage(doc, 0, { scale: SCALE, annotations: false });
  const [all, left] = [said.map(() => 0), said.map(() => 0)];
  printed.forEach((word, i) => {
    if (word < 0) return;
    all[word]!++;
    if (data[i * 4 + 2]! > 60) left[word]!++;
  });
  return left.map((count, word) => count / all[word]!);
}

async function byPhrase(bytes: Uint8Array): Promise<Uint8Array> {
  for (const secret of SECRETS) bytes = (await redactExactText(bytes, 0, secret)).bytes;
  return bytes;
}

/** As the Redact text tool: each word selected and marked, then all applied. */
async function byTool(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PdfDocument.open(bytes);
  const text = extractPageText(doc, 0);
  for (const secret of SECRETS)
    markTextRedaction(doc, 0, redactionRects(doc, 0, text.indexOf(secret), secret.length)!);
  await applyRedactions(doc);
  const out = doc.save();
  doc.dispose();
  return out;
}

const LAYERS = { own: withOwnLayer, Tesseract: async (d: number) => scan(print(d), recognized(d)) };

it.each(
  [0, 1, 2, 5, 90, 180].flatMap((degrees) =>
    (['own', 'Tesseract'] as const).flatMap((layer) =>
      ([byPhrase, byTool] as const).map((redact) => [degrees, layer, redact.name, redact] as const),
    ),
  ),
)(
  'no ink of a redacted word is left on a scan turned %i degrees, layer: %s, %s',
  async (degrees, layer, _, redact) => {
    const printed = print(degrees);
    const doc = await PdfDocument.open(await redact(await LAYERS[layer](degrees)));
    const left = seen(doc, printed);
    const text = extractPageText(doc, 0).replace(/\s+/g, '');
    doc.dispose();
    const secrets = said.map(({ text: word }) => SECRETS.includes(word));
    const state = said.map((word, i) => ({ word: word.text, left: left[i]!, secret: secrets[i] }));
    expect(state.filter((word) => word.secret && word.left)).toEqual([]);
    // a black box covers a little of the words around it, never most of one
    expect(state.filter((word) => !word.secret && word.left < 0.8)).toEqual([]);
    for (const { text: word } of said)
      expect(text.includes(word), word).toBe(!SECRETS.includes(word));
  },
);

it('a part of a word on a scan takes the whole word, as its letters have no known place', async () => {
  const printed = print(0);
  const { bytes, picture } = await redactExactText(scan(printed, recognized(0)), 0, 'umme');
  expect(picture).toBe(true);
  const doc = await PdfDocument.open(bytes);
  expect(seen(doc, printed).slice(0, 3)).toEqual([1, 0, 1]);
  expect(extractPageText(doc, 0)).toContain('Mister 1984');
  doc.dispose();
});

it('refuses to redact text whose place on the scan cannot be told', async () => {
  // the words lie above the picture
  const bytes = scan(print(0), recognized(0), 100);
  await expect(redactExactText(bytes, 0, 'summer')).rejects.toThrow('redact its area instead');
  const doc = await PdfDocument.open(bytes);
  expect(redactionRects(doc, 0, extractPageText(doc, 0).indexOf('summer'), 6)).toBeNull();
  doc.dispose();
});
