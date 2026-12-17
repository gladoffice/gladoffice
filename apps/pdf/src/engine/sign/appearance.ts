// SPDX-License-Identifier: Apache-2.0
/**
 * The text of a visible signature box in any script (docs/spec/pdf-digital-signatures.md,
 * Signing): WinAnsi Helvetica where it draws the line, else the editor's fallback fonts,
 * each embedded as a composite font from the subset they already make for the text.
 */
import { postscriptName, table } from '@gladoffice/fonts/sfnt';
import { sha256Hex } from '@gladoffice/platform/sha256';
import {
  ensureFontsForText,
  fallbackFontFor,
  fallbackSegments,
  FallbackFontError,
  type FallbackFont,
} from '../fonts/fallback';
import { fromLatin1 } from '../text/pdfdoc/bytes';
import { streamObject, type RevisionObject } from '../text/pdfdoc/revision';

// 0x80-0x9f are not Latin-1 in WinAnsi, so they go to the fallback fonts too.
const HELVETICA = /^[\x20-\x7e\xa0-\xff]*$/;

function literal(text: string): string {
  // the fallback fonts are never asked for spaces (an ideographic one in a Japanese name)
  const drawn = text.replace(/\s/g, ' ').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
  return `(${drawn.replace(/[\\()]/g, (c) => '\\' + c)})`;
}

const hex4 = (n: number) => n.toString(16).padStart(4, '0').toUpperCase();

function utf16Hex(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) out += hex4(text.charCodeAt(i));
  return out;
}

function toUnicode(glyphs: Map<number, string>): Uint8Array {
  const entries = [...glyphs].map(([gid, text]) => `<${hex4(gid)}> <${utf16Hex(text)}>`);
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

// The fallback programs are TrueType (the editor loads them as such too).
function compositeFont(
  font: FallbackFont,
  glyphs: Map<number, string>,
  allocate: () => number,
  objects: RevisionObject[],
): number | null {
  const bytes = font.bytes;
  if (String.fromCharCode(...bytes.subarray(0, 4)) === 'OTTO') return null;
  const head = table(bytes, 0, 'head');
  const hhea = table(bytes, 0, 'hhea');
  const hmtx = table(bytes, 0, 'hmtx');
  if (!head || !hhea || !hmtx || head.length < 54 || hhea.length < 36) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const unitsPerEm = v.getUint16(head.at + 18) || 1000;
  const scale = (n: number) => Math.round((n * 1000) / unitsPerEm);
  const metrics = v.getUint16(hhea.at + 34);
  if (!metrics || hmtx.length < metrics * 4) return null;
  const advance = (gid: number) => scale(v.getUint16(hmtx.at + 4 * Math.min(gid, metrics - 1)));
  const bbox = [36, 38, 40, 42].map((offset) => scale(v.getInt16(head.at + offset)));
  const ascent = scale(v.getInt16(hhea.at + 4));
  const descent = scale(v.getInt16(hhea.at + 6));
  // A subset's name starts with six capital letters (PDF 32000-1, 9.6.4).
  const tag = [...sha256Hex(bytes).slice(0, 6)]
    .map((c) => String.fromCharCode(65 + parseInt(c, 16)))
    .join('');
  const name = `${tag}+${postscriptName(bytes).replace(/[^\x21-\x7e]|[()<>[\]{}/%#]/g, '') || 'Font'}`;
  const [type0, cidFont, descriptor, file, unicode] = Array.from({ length: 5 }, allocate) as [
    number,
    number,
    number,
    number,
    number,
  ];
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
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /W [${[
          ...glyphs.keys(),
        ]
          .map((gid) => `${gid} [${advance(gid)}]`)
          .join(' ')}] /CIDToGIDMap /Identity >>`,
      ),
    },
    {
      num: descriptor,
      body: fromLatin1(
        `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${bbox.join(' ')}] /ItalicAngle 0 /Ascent ${ascent} /Descent ${descent} /CapHeight ${ascent} /StemV 80 /FontFile2 ${file} 0 R >>`,
      ),
    },
    { num: file, body: streamObject(`<< /Length1 ${bytes.length} >>`, bytes) },
    { num: unicode, body: streamObject('<< >>', toUnicode(glyphs)) },
  );
  return type0;
}

export interface AppearanceText {
  /** Each starts with its own Tf: a line may switch fonts. */
  lines: string[];
  fonts: string;
  objects: RevisionObject[];
}

export async function appearanceText(
  lines: string[],
  /** As the content writes it, so a line's Tf matches the leading set from it. */
  size: string,
  helvetica: number,
  allocate: () => number,
): Promise<AppearanceText> {
  const helv = (text: string) => `/Helv ${size} Tf ${literal(text)} Tj`;
  const fonts = [`/Helv ${helvetica} 0 R`];
  const objects: RevisionObject[] = [];
  if (lines.every((line) => HELVETICA.test(line)))
    return { lines: lines.map(helv), fonts: fonts.join(' '), objects };
  try {
    await ensureFontsForText(lines.join(''));
  } catch (error) {
    // characters no font has show as `?`; a font that cannot be downloaded stops signing
    if (!(error instanceof FallbackFontError && error.reason === 'coverage')) throw error;
  }
  const used = new Map<FallbackFont, { name: string; glyphs: Map<number, string> }>();
  const shown = lines.map((line) =>
    HELVETICA.test(line)
      ? helv(line)
      : fallbackSegments(line)
          .map((part) => {
            const font = HELVETICA.test(part) ? null : fallbackFontFor(part);
            if (!font) return helv(part);
            let entry = used.get(font);
            if (!entry) used.set(font, (entry = { name: `F${used.size + 1}`, glyphs: new Map() }));
            let codes = '';
            for (const ch of part) {
              const gid = font.coverage.get(ch.codePointAt(0)!) ?? 0;
              if (!entry.glyphs.has(gid)) entry.glyphs.set(gid, ch);
              codes += hex4(gid);
            }
            return `/${entry.name} ${size} Tf <${codes}> Tj`;
          })
          .join(' '),
  );
  for (const [font, { name, glyphs }] of used) {
    const num = compositeFont(font, glyphs, allocate, objects);
    // never reached with the fallback programs; text is never left in a missing font
    if (num === null) throw new Error(`The font ${font.family} cannot be embedded`);
    fonts.push(`/${name} ${num} 0 R`);
  }
  return { lines: shown, fonts: fonts.join(' '), objects };
}
