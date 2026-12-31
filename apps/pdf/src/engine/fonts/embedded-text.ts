// SPDX-License-Identifier: Apache-2.0
/**
 * Text in any script for content we write ourselves: the visible signature box
 * (docs/spec/pdf-digital-signatures.md, Signing) and the fields and text boxes whose own font
 * lacks a character (docs/spec/editors/pdf.md, Text in any script). Each font is embedded as a
 * composite font from the subset the editor already makes for the text.
 */
import { postscriptName, table } from '@gladoffice/fonts/sfnt';
import { scriptRuns } from '@gladoffice/fonts/scripts';
import type { Direction, GlyphCodes } from '@gladoffice/pdf-text/shaping';
import { sha256Hex } from '@gladoffice/platform/sha256';
import {
  ensureFamilyFont,
  ensureFontsForText,
  fallbackFontFor,
  fallbackSegments,
  FallbackFontError,
  familyFontFor,
  subsetOf,
  type FallbackFont,
} from './fallback';
import { concatBytes, fromLatin1 } from '../text/pdfdoc/bytes';
import { streamObject, type RevisionObject } from '../text/pdfdoc/revision';

// 0x80-0x9f are not Latin-1 in WinAnsi, so they go to the fallback fonts too.
export const HELVETICA = /^[\x20-\x7e\xa0-\xff]*$/;

/** Needs joining, mark positions or right-to-left order, which only `shaping` gives. */
const SHAPED = /[\p{scx=Arabic}\p{scx=Hebrew}\p{scx=Thai}\p{scx=Devanagari}]/u;
/** Scripts that Noto Sans and the regional fonts draw; `scriptRuns` names the others' fonts. */
const DRAWN = ['japanese', 'greek', 'cyrillic'];
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;

type Shaping = typeof import('@gladoffice/pdf-text/shaping');
type Fontkit = Awaited<ReturnType<(typeof import('@gladoffice/pdf-text/faces'))['loadFontkit']>>;
let shaping: Shaping | undefined;
let fontkit: Fontkit | undefined;

/** Beside the fallback fonts: a family for the scripts of `DRAWN`, and the bold of either. */
export interface TextFace {
  family?: string;
  bold?: boolean;
}

/** The families to draw with in turn, before the fallback fonts. */
const familiesOf = (fallback: string | null, { family, bold }: TextFace): string[] => {
  const own = fallback ?? family;
  return [...(bold ? [`${own ?? 'Noto Sans'} Bold`] : []), ...(own ? [own] : [])];
};

/**
 * Prepare the fonts (and for right-to-left and joined scripts the shaper) `text` needs. Throws
 * `FallbackFontError`: `download`, or `coverage` once every other character is ready. A `face`
 * that cannot be had is no fault: the fallback fonts draw the text then.
 */
export async function prepareText(text: string, face: TextFace = {}): Promise<void> {
  const wanted = new Map([['', ' ?\xa0']]);
  for (const run of scriptRuns(DRAWN, text.normalize().replace(IGNORABLE, ''))) {
    const family = run.fallback ?? '';
    wanted.set(family, (wanted.get(family) ?? '') + run.text);
  }
  try {
    shaping ??= await import('@gladoffice/pdf-text/shaping');
    if (SHAPED.test(text))
      fontkit ??= await (await import('@gladoffice/pdf-text/faces')).loadFontkit();
  } catch {
    throw new FallbackFontError('download', text);
  }
  let missing = '';
  for (const [family, chars] of wanted) {
    if (!family) {
      const own = familiesOf(null, face);
      for (const name of own) await ensureFamilyFont(name, chars);
      // one of them draws a stretch of text: what it lacks is for the fallback fonts
      const uncovered = [...chars].filter(
        (ch) => ch === '?' || !own.length || own.some((name) => !familyFontFor(name, ch)),
      );
      wanted.set('', uncovered.join(''));
      continue;
    }
    if (face.bold) await ensureFamilyFont(familiesOf(family, face)[0]!, chars);
    if (await ensureFamilyFont(family, `${chars}\u200c\u200d`))
      throw new FallbackFontError('download', chars);
    missing += [...new Set(chars)].filter((ch) => !familyFontFor(family, ch)).join('');
  }
  await ensureFontsForText(wanted.get('')!);
  if (missing) throw new FallbackFontError('coverage', missing);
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
  codes: GlyphCodes;
  shape(text: string, rtl: boolean): Shape;
}

/** Glyphs in drawing order and how far they move the pen, in thousandths of the size. */
interface Shape {
  glyphs: { id: number; text: string; x: number; y: number }[];
  width: number;
}

function useFont(name: string, font: FallbackFont): UsedFont {
  const metrics = readMetrics(font);
  const parsed = fontkit?.create(font.bytes);
  const shape = (text: string, rtl: boolean): Shape => {
    if (parsed) {
      const { glyphs, advance, unitsPerEm } = shaping!.shapeText(parsed, text, rtl ? 'rtl' : 'ltr');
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
  return { ...metrics, name, bytes: font.bytes, codes: new shaping!.GlyphCodes(), shape };
}

async function compositeFont(
  font: UsedFont,
  allocate: () => number,
  objects: RevisionObject[],
): Promise<number> {
  const { bbox, ascent, descent } = font;
  const ids = font.codes.entries.map(({ id }) => id);
  // the prepared font grows with every text of the session: only this one's glyphs go in
  const bytes = await subsetOf(font.bytes, '', ids);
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
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /W [1 [${ids.map(font.advance).join(' ')}]] /CIDToGIDMap ${glyphs} 0 R >>`,
      ),
    },
    {
      num: descriptor,
      body: fromLatin1(
        `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${bbox.join(' ')}] /ItalicAngle 0 /Ascent ${ascent} /Descent ${descent} /CapHeight ${ascent} /StemV 80 /FontFile2 ${file} 0 R >>`,
      ),
    },
    { num: file, body: streamObject(`<< /Length1 ${bytes.length} >>`, bytes) },
    { num: unicode, body: streamObject('<< >>', fromLatin1(font.codes.toUnicode())) },
    {
      num: glyphs,
      body: streamObject(
        '<< >>',
        concatBytes([0, ...ids].map((id) => Uint8Array.of(id >> 8, id & 255))),
      ),
    },
  );
  return type0;
}

function show(font: UsedFont, { glyphs, width }: Shape, size: string): string {
  let pen = 0;
  let rise = 0;
  const moveTo = (x: number) => {
    const by = Math.round(pen - x);
    pen -= by;
    return by ? ` ${by} ` : '';
  };
  const drawn = glyphs.map(({ id, text, x, y }) => {
    const lift = Math.abs(y - rise) > 0.5 ? ` ${((y * Number(size)) / 1000).toFixed(3)} Ts` : '';
    if (lift) rise = y;
    // readers guess a character for a part of a letter without one: a joiner shows nothing
    const glyph = `${moveTo(x)}<${font.codes.code(id, text || '\u200d')}>`;
    pen += font.advance(id);
    return `${lift} [${glyph}] TJ`;
  });
  const line = `${drawn.join('')} [${moveTo(width)}] TJ`.replaceAll('] TJ [', '');
  return `/${font.name} ${size} Tf${line}${rise ? ' 0 Ts' : ''}`;
}

interface TextLine {
  /** The advance at size 1. */
  width: number;
  /** The operators that draw it from the current point, with their own `Tf`. */
  show(size: string): string;
}

/** `base`: the direction of the paragraph, when its first letter does not tell it. */
export const directionRuns = (
  text: string,
  start = 0,
  end = text.length,
  base?: Direction,
): { start: number; end: number; direction: Direction }[] =>
  (SHAPED.test(text) || base === 'rtl') && end > start
    ? shaping!.bidiRuns(text, base, start, end)
    : [{ start, end, direction: 'ltr' }];

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The letters of `text`, each with its marks, from left to right as they are read on paper. */
export function visualOrder(text: string): string[] {
  return directionRuns(text).flatMap(({ start, end, direction }) => {
    const letters = [...graphemes.segment(text.slice(start, end))].map((g) => g.segment);
    return direction === 'rtl' ? letters.reverse() : letters;
  });
}

interface Part {
  text: string;
  rtl: boolean;
  font: FallbackFont | null;
  /** the characters no font has, which `text` shows as question marks */
  missing?: string;
}

/** The lines of one appearance and the fonts they use; `prepareText` comes first. */
export class EmbeddedText {
  private used = new Map<FallbackFont, UsedFont>();
  private lines = new Map<string, TextLine>();

  /**
   * `helvetica` draws the parts it can instead of a fallback font (their width counts 0).
   * `prefix` starts the fonts' names, for resources that have others.
   */
  constructor(
    private helvetica?: (text: string, size: string) => string,
    private prefix = 'F',
  ) {}

  private font(font: FallbackFont): UsedFont {
    let used = this.used.get(font);
    if (!used) this.used.set(font, (used = useFont(`${this.prefix}${this.used.size + 1}`, font)));
    return used;
  }

  /** `text` in drawing order, cut where the direction or the font changes. */
  private parts(text: string, start: number, end: number, face: TextFace, base?: Direction) {
    return directionRuns(text, start, end, base).flatMap((run) => {
      const rtl = run.direction === 'rtl';
      const parts = scriptRuns(DRAWN, text.slice(run.start, run.end)).flatMap((piece) => {
        const drawing = (text: string) =>
          familiesOf(piece.fallback, face).find((name) =>
            [...text].some((ch) => familyFontFor(name, ch)),
          );
        // a font may have the space and none of the letters
        const family = drawing(piece.text.replace(/\s/gu, '')) ?? drawing(piece.text);
        return fallbackSegments(piece.text, family).flatMap((part): Part[] => {
          const font = (family && familyFontFor(family, part)) || fallbackFontFor(part);
          if (font) return [{ text: part, rtl, font }];
          const seen = part.replace(IGNORABLE, '');
          const shown = seen.replace(/[^\s]/gu, '?');
          return shown ? [{ text: shown, rtl, font: fallbackFontFor(shown), missing: seen }] : [];
        });
      });
      return rtl ? parts.reverse() : parts;
    });
  }

  /** Whether the prepared fonts have every character of `text`. */
  draws(text: string, face: TextFace): boolean {
    const missing = this.parts(text, 0, text.length, face).flatMap((part) =>
      part.missing === undefined ? [] : [part.missing],
    );
    // every font has these: it did not arrive
    if (missing.some((part) => /[!-~]/.test(part))) throw new FallbackFontError('download', text);
    return !missing.length;
  }

  /** Forgets the lines laid out so far; what they drew stays among the fonts. */
  forgetLines(): void {
    this.lines.clear();
  }

  /** The characters of `text` from `start` to `end`, in the direction the whole text has. */
  line(
    text: string,
    start = 0,
    end = text.length,
    face: TextFace = {},
    base?: Direction,
  ): TextLine {
    // a line is wrapped again for each size tried
    const key = `${start} ${end} ${face.family} ${face.bold} ${base} ${text}`;
    const laid = this.lines.get(key) ?? this.layLine(text, start, end, face, base);
    this.lines.set(key, laid);
    return laid;
  }

  private layLine(
    text: string,
    start: number,
    end: number,
    face: TextFace,
    base?: Direction,
  ): TextLine {
    let width = 0;
    const shows = this.parts(text.replace(/\p{Cc}/gu, ' '), start, end, face, base).map((part) => {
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
  async fonts(allocate: () => number, objects: RevisionObject[]): Promise<string> {
    let entries = '';
    for (const font of this.used.values())
      if (font.codes.entries.length)
        entries += `/${font.name} ${await compositeFont(font, allocate, objects)} 0 R `;
    return entries;
  }
}
