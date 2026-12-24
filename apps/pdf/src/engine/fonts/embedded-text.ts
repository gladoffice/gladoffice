// SPDX-License-Identifier: Apache-2.0
/**
 * Text in any script for content we write ourselves: the visible signature box
 * (docs/spec/pdf-digital-signatures.md, Signing) and the fields and text boxes whose own font
 * lacks a character (docs/spec/editors/pdf.md, Text in any script). Each font is embedded as a
 * composite font from the subset the editor already makes for the text.
 */
import { postscriptName, table } from '@gladoffice/fonts/sfnt';
import { SCRIPTS } from '@gladoffice/fonts/scripts';
import { sha256Hex } from '@gladoffice/platform/sha256';
import {
  ensureFamilyFont,
  ensureFontsForText,
  fallbackFontFor,
  fallbackSegments,
  FallbackFontError,
  familyFontFor,
  type FallbackFont,
} from './fallback';
import { concatBytes, fromLatin1 } from '../text/pdfdoc/bytes';
import { streamObject, type RevisionObject } from '../text/pdfdoc/revision';

// 0x80-0x9f are not Latin-1 in WinAnsi, so they go to the fallback fonts too.
export const HELVETICA = /^[\x20-\x7e\xa0-\xff]*$/;

/** Needs joining, mark positions or right-to-left order, which only `shaping` gives. */
const SHAPED = /[\p{scx=Arabic}\p{scx=Hebrew}\p{scx=Thai}\p{scx=Devanagari}]/u;
/** The scripts neither Noto Sans nor the regional Chinese and Japanese fonts draw. */
const SCRIPT_FAMILIES = SCRIPTS.flatMap(({ name, re, fallback: family }) => {
  if (name === 'Hangul') return [{ re, family }];
  // with the marks and punctuation a script shares, such as the Arabic comma
  return SHAPED.source.includes(`=${name}`)
    ? [{ re: new RegExp(`\\p{scx=${name}}`, 'u'), family }]
    : [];
});
/** The accents Latin shares with Hebrew stay with Noto Sans. */
const familyOf = (ch: string) =>
  /[\u0300-\u036f]/.test(ch) ? undefined : SCRIPT_FAMILIES.find(({ re }) => re.test(ch))?.family;
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;

type Fontkit = Awaited<ReturnType<(typeof import('@gladoffice/pdf-text/faces'))['loadFontkit']>>;
let shaping: (typeof import('@gladoffice/pdf-text/shaping') & { fontkit: Fontkit }) | undefined;

/**
 * Prepare the fonts (and for right-to-left and joined scripts the shaper) `text` needs. Throws
 * `FallbackFontError`: `download`, or `coverage` once every other character is ready.
 */
export async function prepareText(text: string): Promise<void> {
  const chars = [...new Set(text.replace(IGNORABLE, ''))];
  let missing = '';
  for (const { family } of SCRIPT_FAMILIES) {
    const own = chars.filter((ch) => familyOf(ch) === family).join('');
    if (own && (await ensureFamilyFont(family, `${own} \u200c\u200d`)))
      throw new FallbackFontError('download', own);
    missing += [...own].filter((ch) => !familyFontFor(family, ch)).join('');
  }
  if (SHAPED.test(text) && !shaping) {
    try {
      const [module, { loadFontkit }] = await Promise.all([
        import('@gladoffice/pdf-text/shaping'),
        import('@gladoffice/pdf-text/faces'),
      ]);
      shaping = { ...module, fontkit: await loadFontkit() };
    } catch {
      throw new FallbackFontError('download', text);
    }
  }
  // `?` stands for a character without a font; the no-break space has even ASCII prepared
  await ensureFontsForText(`${chars.filter((ch) => !familyOf(ch)).join('')}?\xa0`);
  if (missing) throw new FallbackFontError('coverage', missing);
}

const hex4 = (n: number) => n.toString(16).padStart(4, '0').toUpperCase();
const utf16Hex = (text: string) =>
  Array.from({ length: text.length }, (_, i) => hex4(text.charCodeAt(i))).join('');

/** A glyph as the content writes it: one code for each (glyph, text) pair, as letters of
 *  Arabic share an outline. */
interface Code {
  code: number;
  glyph: number;
  text: string;
}

function toUnicode(codes: Code[]): Uint8Array {
  const entries = codes.flatMap(({ code, text }) =>
    text ? [`<${hex4(code)}> <${utf16Hex(text)}>`] : [],
  );
  const blocks: string[] = [];
  // a bfchar block holds at most 100 entries (PDF 32000-1, 9.10.3)
  for (let i = 0; i < entries.length; i += 100) {
    const block = entries.slice(i, i + 100);
    blocks.push(`${block.length} beginbfchar\n${block.join('\n')}\nendbfchar`);
  }
  return fromLatin1(
    [
      '/CIDInit /ProcSet findresource begin',
      '12 dict begin',
      'begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      '/CMapName /Adobe-Identity-UCS def',
      '/CMapType 2 def',
      '1 begincodespacerange',
      '<0000> <FFFF>',
      'endcodespacerange',
      ...blocks,
      'endcmap',
      'CMapName currentdict /CMap defineresource pop',
      'end',
      'end',
    ].join('\n'),
  );
}

interface Metrics {
  /** in thousandths of the size, as all of these */
  advance(glyph: number): number;
  bbox: number[];
  ascent: number;
  descent: number;
}

// The fallback programs are TrueType (the editor loads them as such too).
function readMetrics({ family, bytes }: FallbackFont): Metrics {
  const head = table(bytes, 0, 'head');
  const hhea = table(bytes, 0, 'hhea');
  const hmtx = table(bytes, 0, 'hmtx');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = hhea && hhea.length >= 36 ? v.getUint16(hhea.at + 34) : 0;
  // never reached with the fallback programs; text is never left in a missing font
  if (
    String.fromCharCode(...bytes.subarray(0, 4)) === 'OTTO' ||
    !(head && hhea && hmtx && count && head.length >= 54 && hmtx.length >= count * 4)
  )
    throw new Error(`The font ${family} cannot be embedded`);
  const scale = (n: number) => Math.round((n * 1000) / (v.getUint16(head.at + 18) || 1000));
  return {
    advance: (glyph) => scale(v.getUint16(hmtx.at + 4 * Math.min(glyph, count - 1))),
    bbox: [36, 38, 40, 42].map((offset) => scale(v.getInt16(head.at + offset))),
    ascent: scale(v.getInt16(hhea.at + 4)),
    descent: scale(v.getInt16(hhea.at + 6)),
  };
}

interface UsedFont extends Metrics {
  name: string;
  bytes: Uint8Array;
  codes: Map<string, Code>;
  shape(text: string, rtl: boolean): Shape;
}

/** Glyphs in drawing order and how far they move the pen, in thousandths of the size. */
interface Shape {
  glyphs: { id: number; text: string; x: number; y: number }[];
  width: number;
}

function useFont(name: string, font: FallbackFont): UsedFont {
  const metrics = readMetrics(font);
  const parsed = shaping?.fontkit.create(font.bytes);
  const shape = (text: string, rtl: boolean): Shape => {
    if (shaping && parsed) {
      const { glyphs, advance, unitsPerEm } = shaping.shapeText(parsed, text, rtl ? 'rtl' : 'ltr');
      const scale = 1000 / unitsPerEm;
      return {
        glyphs: glyphs.map((g) => ({ id: g.id, text: g.text, x: g.x * scale, y: g.y * scale })),
        width: advance * scale,
      };
    }
    let width = 0;
    const glyphs = [...text].map((ch) => {
      const id = font.coverage.get(ch.codePointAt(0)!) ?? 0;
      const x = width;
      width += metrics.advance(id);
      return { id, text: ch, x, y: 0 };
    });
    return { glyphs, width };
  };
  return { ...metrics, name, bytes: font.bytes, codes: new Map(), shape };
}

function compositeFont(font: UsedFont, allocate: () => number, objects: RevisionObject[]): number {
  const { bytes, bbox, ascent, descent } = font;
  const codes = [...font.codes.values()];
  // A subset's name starts with six capital letters (PDF 32000-1, 9.6.4).
  const tag = [...sha256Hex(bytes).slice(0, 6)]
    .map((c) => String.fromCharCode(65 + parseInt(c, 16)))
    .join('');
  const name = `${tag}+${postscriptName(bytes).replace(/[^\x21-\x7e]|[()<>[\]{}/%#]/g, '') || 'Font'}`;
  const [type0, cidFont, descriptor, file, unicode, glyphs] = Array.from(
    { length: 6 },
    allocate,
  ) as [number, number, number, number, number, number];
  objects.push(
    {
      num: type0,
      body: fromLatin1(
        `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cidFont} 0 R] /ToUnicode ${unicode} 0 R >>`,
      ),
    },
    {
      num: cidFont,
      body: fromLatin1(
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /W [1 [${codes
          .map(({ glyph }) => font.advance(glyph))
          .join(' ')}]] /CIDToGIDMap ${glyphs} 0 R >>`,
      ),
    },
    {
      num: descriptor,
      body: fromLatin1(
        `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${bbox.join(' ')}] /ItalicAngle 0 /Ascent ${ascent} /Descent ${descent} /CapHeight ${ascent} /StemV 80 /FontFile2 ${file} 0 R >>`,
      ),
    },
    { num: file, body: streamObject(`<< /Length1 ${bytes.length} >>`, bytes) },
    { num: unicode, body: streamObject('<< >>', toUnicode(codes)) },
    {
      num: glyphs,
      body: streamObject(
        '<< >>',
        concatBytes([
          new Uint8Array(2),
          ...codes.map(({ glyph }) => Uint8Array.of(glyph >> 8, glyph & 255)),
        ]),
      ),
    },
  );
  return type0;
}

function show(font: UsedFont, { glyphs, width }: Shape, size: string): string {
  let out = `/${font.name} ${size} Tf`;
  let array = '';
  let pen = 0;
  let rise = 0;
  const moveTo = (x: number) => {
    const by = Math.round(pen - x);
    if (by) array += ` ${by} `;
    pen -= by;
  };
  const flush = () => {
    if (array) out += ` [${array}] TJ`;
    array = '';
  };
  for (const glyph of glyphs) {
    if (Math.abs(glyph.y - rise) > 0.5) {
      flush();
      rise = glyph.y;
      out += ` ${((rise * Number(size)) / 1000).toFixed(3)} Ts`;
    }
    const key = `${glyph.id}:${glyph.text}`;
    let entry = font.codes.get(key);
    if (!entry)
      font.codes.set(
        key,
        (entry = { code: font.codes.size + 1, glyph: glyph.id, text: glyph.text }),
      );
    moveTo(glyph.x);
    array += `<${hex4(entry.code)}>`;
    pen += font.advance(glyph.id);
  }
  moveTo(width);
  flush();
  return rise ? `${out} 0 Ts` : out;
}

interface TextLine {
  /** The advance at size 1. */
  width: number;
  /** The operators that draw it from the current point, with their own `Tf`. */
  show(size: string): string;
}

const directionRuns = (text: string, start = 0, end = text.length) =>
  shaping && SHAPED.test(text) && end > start
    ? shaping.bidiRuns(text, undefined, start, end)
    : [{ start, end, direction: 'ltr' }];

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The letters of `text`, each with its marks, from left to right as they are read on paper. */
export function visualOrder(text: string): string[] {
  return directionRuns(text).flatMap(({ start, end, direction }) => {
    const letters = [...graphemes.segment(text.slice(start, end))].map((g) => g.segment);
    return direction === 'rtl' ? letters.reverse() : letters;
  });
}

/** The lines of one appearance and the fonts they use; `prepareText` comes first. */
export class EmbeddedText {
  private used = new Map<FallbackFont, UsedFont>();

  /** `helvetica` draws the parts it can instead of a fallback font (their width counts 0). */
  constructor(private helvetica?: (text: string, size: string) => string) {}

  private font(font: FallbackFont): UsedFont {
    let used = this.used.get(font);
    if (!used) this.used.set(font, (used = useFont(`F${this.used.size + 1}`, font)));
    return used;
  }

  /** `text` in drawing order, cut where the direction or the font changes. */
  private parts(text: string, start: number, end: number) {
    return directionRuns(text, start, end).flatMap((run) => {
      const rtl = run.direction === 'rtl';
      const pieces: { text: string; family: string | undefined }[] = [];
      for (const ch of text.slice(run.start, run.end)) {
        const last = pieces.at(-1);
        const family = familyOf(ch);
        // a space or a mark stays with the word it follows
        if (last && (last.family === family || /[\s\p{Script=Inherited}]/u.test(ch)))
          last.text += ch;
        else pieces.push({ text: ch, family });
      }
      const parts = pieces.flatMap(({ text: piece, family }) =>
        fallbackSegments(piece, family).flatMap((part) => {
          const font = (family && familyFontFor(family, part)) || fallbackFontFor(part);
          if (font) return [{ text: part, rtl, font }];
          const shown = part.replace(IGNORABLE, '').replace(/[^\s]/gu, '?');
          return shown ? [{ text: shown, rtl, font: fallbackFontFor(shown) }] : [];
        }),
      );
      return rtl ? parts.reverse() : parts;
    });
  }

  /** The characters of `text` from `start` to `end`, in the direction the whole text has. */
  line(text: string, start = 0, end = text.length): TextLine {
    let width = 0;
    const shows = this.parts(text.replace(/\p{Cc}/gu, ' '), start, end).map((part) => {
      if (this.helvetica && (!part.font || HELVETICA.test(part.text)))
        return (size: string) => this.helvetica!(part.text, size);
      if (!part.font) throw new FallbackFontError('download', part.text);
      const font = this.font(part.font);
      const shape = font.shape(part.text, part.rtl);
      width += shape.width / 1000;
      return (size: string) => show(font, shape, size);
    });
    return { width, show: (size) => shows.map((show) => show(size)).join(' ') };
  }

  /** The `/Font` entries of the lines shown so far; their objects are added to `objects`. */
  fonts(allocate: () => number, objects: RevisionObject[]): string {
    return [...this.used.values()]
      .filter((font) => font.codes.size)
      .map((font) => `/${font.name} ${compositeFont(font, allocate, objects)} 0 R`)
      .join(' ');
  }
}
