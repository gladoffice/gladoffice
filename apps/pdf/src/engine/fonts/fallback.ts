// SPDX-License-Identifier: Apache-2.0
/**
 * Font programs for editing, decorations and OCR (docs/spec/fonts.md, PDF editor).
 *
 * Every program a document embeds is a subset made for the text it draws, never a whole
 * font file. Subsets come from the family the user chose (a GladOffice or device font,
 * through `sfntBytes`, or for an Office family the device does not give, its bundled
 * metric-compatible face), from the regional CJK fallback (the GladOffice Noto Sans SC, TC or
 * JP) and from two bundled programs cut here (the Latin Noto Sans, the Rare Han).
 *
 * A GladOffice family is cut by unicode-range into several files and a font cannot be
 * merged back from them (PDFium embeds one font program per font), so each file the
 * text touches gives its own subset and its own PDF font: text that spans files is drawn
 * as one object per file (`fallbackSegments`). A file's subset grows with the characters
 * asked of it; each growth is a new program with a new id, so text already on a page
 * keeps the program it was drawn with and only the grown file is embedded again.
 */
import type { HostedFamily, SfntRefusal, SfntResult } from '@gladoffice/fonts';
import manifest from '@gladoffice/fonts/hosted/manifest.json';
import { deviceFonts, pickLocalFontFace } from '@gladoffice/fonts/device';
import { metricCompatible } from '@gladoffice/fonts/metric-compatible';
import { scriptRuns } from '@gladoffice/fonts/scripts';
import type { Subsetter } from '@gladoffice/pdf-text/subset';
import {
  getCjkRegion,
  getRegionalFontSource,
  getRareHanFontSource,
  getFallbackFontSource,
  getOfficeFaceSource,
  getSubsetWasmSource,
  setFallbackFontSource,
  setRareHanFontSource,
  setRegionalFontSource,
  type CjkRegion,
  type FallbackFontSource,
} from '../text/config';
import { parseTrueTypeCmap } from '../text/charcode/CmapResolver';
import { isBoldFamily, isItalicFamily, nearestStandardFont } from '../text/util/fontFamily';
import { sha256Hex } from '@gladoffice/platform/sha256';

/** Scripts that Noto Sans and the regional fonts draw; `scriptRuns` names the others' fonts. */
export const DRAWN = ['japanese', 'greek', 'cyrillic'];

/**
 * Whether `text` is for `EmbeddedText`: one of its scripts has a font of its own, and most of
 * those are joined, stacked or written from the right, also where Noto Sans has their letters.
 */
export const needsScriptFont = (text: string): boolean =>
  scriptRuns(DRAWN, text).some((run) => run.fallback);

/** The GladOffice families behind the regional CJK fallback. */
const REGIONAL_FAMILIES = {
  SC: 'Noto Sans SC',
  TC: 'Noto Sans TC',
  JP: 'Noto Sans JP',
} as const;

/** The fallback faces used by the editor and the command-line decoration tools. */
export function configureFallbackFonts(
  latin: FallbackFontSource,
  rareHan: FallbackFontSource,
): void {
  setFallbackFontSource(latin);
  for (const region of Object.keys(REGIONAL_FAMILIES) as CjkRegion[]) {
    setRegionalFontSource(region, { family: REGIONAL_FAMILIES[region] });
  }
  setRareHanFontSource({
    ...rareHan,
    sha256: '27e89add57725e677c0b4b8a87b5bc945ccc0556fabe258c017b9f9ddf770773',
  });
}

export class FallbackFontError extends Error {
  constructor(
    readonly reason: 'download' | 'coverage',
    readonly characters: string,
  ) {
    super(
      reason === 'download'
        ? 'A font this text needs could not be loaded. Connect to the internet and try again.'
        : 'The fallback font does not cover all of these characters.',
    );
  }
}

/** One embeddable subset: its bytes and its cmap (code point to glyph id). */
export interface FallbackFont {
  id: string;
  family: string;
  bytes: Uint8Array;
  coverage: Map<number, number>;
}

/** The subsets that draw some characters, as `sfntBytes` gives them. */
type Subsets = (chars: string) => Promise<SfntResult>;
/** The file a code point is drawn from, or null when the font has none for it. */
type FileOf = (codePoint: number) => string | null;

/** One font's subsets so far: one per file it is cut into. */
interface Shelf {
  key: string;
  family: string;
  subsets: Subsets;
  files: () => Promise<FileOf | null>;
  asked: Set<string>;
  current: Map<string, { chars: string; fonts: FallbackFont[] }>;
  refused?: SfntRefusal;
  queue: Promise<unknown>;
}

let generation = 0;
const familyShelves = new Map<string, Shelf>();
let programShelves = new WeakMap<FallbackFontSource, Shelf>();

/** The GladOffice families (the catalogue's manifest; the loader and sfntBytes load on use). */
const HOSTED = (manifest as unknown as { families: Record<string, HostedFamily> }).families;
const gladofficeFonts = () => import('@gladoffice/fonts');

/** Whether `family` is a GladOffice font (served from our origin). */
export function isGladOfficeFamily(family: string): boolean {
  return !!HOSTED[hostedName(family)];
}

let engineSubsetter: Promise<Subsetter> | null = null;
/** `bytes` cut down to `chars` and `glyphs` (which keep their numbers). */
export async function subsetOf(
  bytes: Uint8Array,
  chars: string,
  glyphs?: number[],
): Promise<Uint8Array> {
  engineSubsetter ??= import('@gladoffice/pdf-text/subset').then(({ fetchSubsetWasm, subsetter }) =>
    subsetter(() => (getSubsetWasmSource() ?? fetchSubsetWasm)()),
  );
  // one that did not arrive is asked for again
  engineSubsetter.catch(() => (engineSubsetter = null));
  return (await engineSubsetter).subset(bytes, chars, { glyphs });
}

const oneFile: () => Promise<FileOf> = async () => () => '';

/** A GladOffice family's files, chosen as `sfntBytes` and the browser choose them. */
async function gladofficeFiles(family: string, weight: number): Promise<FileOf | null> {
  const { facesForWeight, familyFaces, inRange } = await gladofficeFonts();
  const list = await familyFaces(hostedName(family));
  if (!list) return null;
  const faces = facesForWeight(list.faces, weight, isItalicFamily(family));
  const covers = faces.map((f) => (f.r === undefined ? () => true : inRange(list.ranges[f.r]!)));
  return (codePoint) => {
    for (let at = covers.length - 1; at >= 0; at--)
      if (covers[at]!(codePoint)) return faces[at]!.file;
    return null;
  };
}

function newShelf(key: string, family: string, subsets: Subsets, files: Shelf['files']): Shelf {
  return {
    key,
    family,
    subsets,
    files,
    asked: new Set(),
    current: new Map(),
    queue: Promise.resolve(),
  };
}

const weightOf = (family: string) => (isBoldFamily(family) ? 700 : 400);

/** A run's family names its style, "Calibri Bold Italic"; GladOffice and Office families have none. */
const unstyled = (family: string) => family.replace(/(?: Bold)?(?: Italic)?$/, '');
const hostedName = (family: string) => (HOSTED[unstyled(family)] ? unstyled(family) : family);

/** The bundled metric-compatible face that draws an Office family (Calibri: Carlito). */
function officeFace(family: string): FallbackFontSource | undefined {
  const face = metricCompatible(unstyled(family));
  return face ? getOfficeFaceSource(face, weightOf(family)) : undefined;
}

/** `family`'s subsets: its own face, else (an Office family) its metric-compatible face. */
async function familySubsets(family: string, weight: number, chars: string): Promise<SfntResult> {
  const { sfntBytes } = await gladofficeFonts();
  const own = await sfntBytes(hostedName(family), weight, chars, {
    italic: isItalicFamily(family),
  });
  const face = own.ok || own.reason !== 'unavailable' ? undefined : officeFace(family);
  const bytes = face && (await loadFontProgram(face));
  if (!bytes) return own;
  return { ok: true, faces: [{ bytes: await subsetOf(bytes, chars), text: chars }] };
}

function familyShelf(family: string): Shelf {
  const weight = weightOf(family);
  const key = `${family}|${weight}`;
  let shelf = familyShelves.get(key);
  if (!shelf) {
    shelf = newShelf(
      key,
      family,
      (chars) => familySubsets(family, weight, chars),
      isGladOfficeFamily(family) ? () => gladofficeFiles(family, weight) : oneFile,
    );
    familyShelves.set(key, shelf);
  }
  return shelf;
}

function programShelf(source: FallbackFontSource, family: string): Shelf {
  if (source.family) return familyShelf(source.family);
  let shelf = programShelves.get(source);
  if (!shelf) {
    shelf = newShelf(
      `${family}#${++generation}`,
      family,
      async (chars) => {
        const bytes = await loadFontProgram(source);
        if (!bytes) return { ok: false, reason: 'unavailable' };
        try {
          return { ok: true, faces: [{ bytes: await subsetOf(bytes, chars), text: chars }] };
        } catch {
          return { ok: false, reason: 'unavailable' };
        }
      },
      oneFile,
    );
    programShelves.set(source, shelf);
  }
  return shelf;
}

function program(shelf: Shelf, bytes: Uint8Array): FallbackFont | null {
  let coverage: Map<number, number> | null = null;
  try {
    coverage = parseTrueTypeCmap(bytes);
  } catch {
    coverage = null;
  }
  if (!coverage?.size) return null;
  return { id: `${shelf.key}#${++generation}`, family: shelf.family, bytes, coverage };
}

async function grow(shelf: Shelf, text: string): Promise<SfntRefusal | null> {
  const missing = [...new Set(text)].filter((ch) => !shelf.asked.has(ch) && !/\p{Cc}/u.test(ch));
  if (missing.length === 0) return null;
  const fileOf = await shelf.files();
  if (!fileOf) return 'unavailable';
  const grown = new Map<string, string>();
  for (const ch of missing) {
    const file = fileOf(ch.codePointAt(0)!);
    if (file !== null) grown.set(file, (grown.get(file) ?? '') + ch);
  }
  for (const [file, chars] of grown) {
    const all = (shelf.current.get(file)?.chars ?? '') + chars;
    const result = await shelf.subsets(all);
    if (!result.ok) return result.reason;
    const fonts = result.faces.flatMap((face) => program(shelf, face.bytes) ?? []);
    shelf.current.set(file, { chars: all, fonts });
  }
  for (const ch of missing) shelf.asked.add(ch);
  return null;
}

/** Make `shelf` draw every character of `text` it has (one change at a time). */
function prepare(shelf: Shelf, text: string): Promise<SfntRefusal | null> {
  if (shelf.refused) return Promise.resolve(shelf.refused);
  const run = shelf.queue.then(() => grow(shelf, text));
  shelf.queue = run.catch(() => undefined);
  return run.then(
    (reason) => {
      // a license does not change; a failed download may be retried
      if (reason === 'restricted-license') shelf.refused = reason;
      return reason;
    },
    () => 'unavailable' as const,
  );
}

const fontsOf = (shelf: Shelf | undefined): FallbackFont[] =>
  shelf ? [...shelf.current.values()].flatMap((file) => file.fonts) : [];

/** Every character of `text` has a glyph in `font` (control characters draw nothing). */
function fontCovers(font: FallbackFont, text: string): boolean {
  return [...text].every((ch) => /\p{Cc}/u.test(ch) || !!font.coverage.get(ch.codePointAt(0)!));
}

const covering = (shelf: Shelf | undefined, text: string) =>
  fontsOf(shelf).find((font) => fontCovers(font, text)) ?? null;

function hasCjk(text: string): boolean {
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u.test(
    text,
  );
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function fetchProgram(url: string | undefined): Promise<Uint8Array | null> {
  if (!url) return null;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(60_000),
    credentials: 'omit',
  });
  return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
}

async function readProgram(source: FallbackFontSource): Promise<Uint8Array | null> {
  if (source.bytes?.length) return source.bytes;
  const cache = source.cache;
  const validate = (bytes: Uint8Array) =>
    bytes.length > 0 && (!source.sha256 || sha256Hex(bytes) === source.sha256);
  if (cache && source.url) {
    try {
      const bytes = await cache.get(source.url);
      if (bytes) {
        if (validate(bytes)) return bytes;
        await cache.delete(source.url);
      }
    } catch {
      /* A cache failure must not prevent a network load. */
    }
  }
  let bytes = await (source.load?.() ?? fetchProgram(source.url));
  if (!bytes) return null;
  // Programs over the hosting size limit are served gzipped (RareHan.ttf.gz).
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzip(bytes);
  if (!validate(bytes)) return null;
  if (cache && source.url) {
    try {
      await cache.put(source.url, bytes);
    } catch {
      /* Quota exhaustion still permits using the font this session. */
    }
  }
  return bytes;
}

const programs = new WeakMap<
  FallbackFontSource,
  { bytes?: Uint8Array; pending?: Promise<Uint8Array | null> }
>();

/** A bundled program's whole bytes (kept for the session; only subsets are embedded). */
export async function loadFontProgram(source: FallbackFontSource): Promise<Uint8Array | null> {
  let entry = programs.get(source);
  if (!entry) programs.set(source, (entry = {}));
  if (entry.bytes) return entry.bytes;
  entry.pending ??= readProgram(source)
    .then((bytes) => (bytes ? (entry.bytes = bytes) : null))
    .catch(() => null)
    // Failed downloads can be retried, including after reconnecting.
    .finally(() => (entry.pending = undefined));
  return entry.pending;
}

const configured = (source: FallbackFontSource) =>
  !!(source.family || source.bytes || source.url || source.load);

/** The regional fallback's bold face, for text beside bold letters; it is a hosted family's alone. */
function boldRegional(family: string): Shelf | undefined {
  const regional = getRegionalFontSource(getCjkRegion()).family;
  return regional && /bold|black|heavy/i.test(family) ? familyShelf(`${regional} Bold`) : undefined;
}

function fallbackShelves(beside = ''): Shelf[] {
  const bold = boldRegional(beside);
  const [latin = [], ...others] = [
    [getFallbackFontSource(), 'Noto Sans'] as const,
    [getRegionalFontSource(getCjkRegion()), REGIONAL_FAMILIES[getCjkRegion()]] as const,
    [getRareHanFontSource(), 'GladOffice Rare Han'] as const,
  ].map(([source, family]) => (configured(source) ? [programShelf(source, family)] : []));
  return [...latin, ...(bold ? [bold] : []), ...others.flat()];
}

const BOX = '□';
/** Draws the characters of an `optional` program that is not to be had, each as a box. */
let boxes: FallbackFont | null = null;

/** The characters drawn as boxes since the last reset. */
export const boxedCharacters = () => String.fromCodePoint(...(boxes?.coverage.keys() ?? []));

async function drawAsBoxes(chars: string): Promise<boolean> {
  const region = getCjkRegion();
  await prepare(programShelf(getRegionalFontSource(region), REGIONAL_FAMILIES[region]), BOX);
  const font = fallbackFontFor(BOX);
  if (!font) return false;
  const glyph = font.coverage.get(BOX.codePointAt(0)!)!;
  const coverage = new Map(boxes?.coverage);
  for (const ch of chars) coverage.set(ch.codePointAt(0)!, glyph);
  boxes = { ...font, id: `boxes#${++generation}`, coverage };
  return true;
}

/**
 * A prepared fallback program that draws the whole of `text`, never missing glyphs: a bold one
 * beside a bold `family` where there is one.
 */
export function fallbackFontFor(text: string, family = ''): FallbackFont | null {
  for (const shelf of fallbackShelves(family)) {
    const font = covering(shelf, text);
    if (font) return font;
  }
  return boxes && fontCovers(boxes, text) ? boxes : null;
}

/** Whether `ch` has the fallback it gets beside `family`: the regular one may come before the bold. */
export function fallbackReady(ch: string, family = ''): boolean {
  const font = fallbackFontFor(ch, family);
  const bold = boldRegional(family);
  return !!font && (!bold || bold.asked.has(ch) || font === covering(fallbackShelves()[0], ch));
}

/** A prepared subset of `family` that draws the whole of `text`, or null. */
export function familyFontFor(family: string, text: string): FallbackFont | null {
  return covering(familyShelves.get(`${family}|${weightOf(family)}`), text);
}

/**
 * Split a word only where its characters need different programs: the chosen family's
 * subsets first, then the fallbacks.
 */
export function fallbackSegments(text: string, family?: string): string[] {
  const fontFor = (part: string) =>
    (family ? familyFontFor(family, part) : null) ?? fallbackFontFor(part, family);
  if (fontFor(text)) return [text];
  const chunks: { text: string; id: string | undefined }[] = [];
  for (const ch of text) {
    const id = fontFor(ch)?.id;
    const last = chunks[chunks.length - 1];
    if (last && last.id === id) last.text += ch;
    else chunks.push({ text: ch, id });
  }
  return chunks.map((part) => part.text);
}

/** Prepare the fallback programs `text` needs beside `family`, or say why they cannot be had. */
export async function ensureFontsForText(text: string, family = ''): Promise<void> {
  if ([...text].every((ch) => ch.codePointAt(0)! < 128)) return;
  const without = (has: (ch: string) => boolean) =>
    [...new Set(text)].filter((ch) => !/\s/u.test(ch) && !has(ch)).join('');
  const uncovered = () => without((ch) => !!fallbackFontFor(ch, family));
  const latin = getFallbackFontSource();
  // a Latin face that could not load (offline) leaves Cyrillic or Greek to no font at all
  const latinFailed =
    configured(latin) && !!(await prepare(programShelf(latin, 'Noto Sans'), text));
  // a bold face that cannot be had leaves its letters to the regular one
  const bold = boldRegional(family);
  const light = bold && without((ch) => fallbackReady(ch, family));
  if (light) await prepare(bold, light);
  // it has symbols too, such as arrows and units
  if (uncovered()) {
    const region = getCjkRegion();
    const source = getRegionalFontSource(region);
    if (await prepare(programShelf(source, REGIONAL_FAMILIES[region]), uncovered()))
      throw new FallbackFontError('download', uncovered());
  }
  if (!uncovered()) return;
  const rareHan = getRareHanFontSource();
  if (hasCjk(uncovered()) && configured(rareHan)) {
    if (
      (await prepare(programShelf(rareHan, 'GladOffice Rare Han'), uncovered())) &&
      !(rareHan.optional && (await drawAsBoxes([...uncovered()].filter(hasCjk).join(''))))
    )
      throw new FallbackFontError('download', uncovered());
  }
  const missing = uncovered();
  if (missing) throw new FallbackFontError(latinFailed ? 'download' : 'coverage', missing);
}

/**
 * Prepare subsets of the chosen `family` (a GladOffice or device font) for `text`. Null
 * when they are ready, or nothing is needed (a standard PDF font); else why not:
 * `restricted-license` or `unavailable` (offline, or a device font without access).
 */
export async function ensureFamilyFont(family: string, text: string): Promise<SfntRefusal | null> {
  if (!family || nearestStandardFont(family) === family) return null;
  return prepare(familyShelf(family), text);
}

/** Whether some subset of `family` is ready (it was chosen and could be read). */
export function familyFontReady(family: string): boolean {
  return fontsOf(familyShelves.get(`${family}|${weightOf(family)}`)).length > 0;
}

/**
 * Whether edits in `family` should complete from its own face: a GladOffice family, one
 * already embedded, an Office family with a bundled metric-compatible face, or an
 * installed one the user has listed. Never prompts.
 */
export function canEmbedFamily(family: string): boolean {
  if (!family || nearestStandardFont(family) === family) return false;
  if (isGladOfficeFamily(family) || familyFontReady(family) || officeFace(family)) return true;
  const listed = deviceFonts();
  return !!listed && !!pickLocalFontFace(listed, family);
}

/** Whether `text` has characters `family`'s own face was not asked for yet. Never prompts. */
export function familyNeeds(family: string, text: string): boolean {
  if (!canEmbedFamily(family)) return false;
  const shelf = familyShelves.get(`${family}|${weightOf(family)}`);
  if (shelf?.refused) return false;
  return [...text].some((ch) => !/\p{Cc}/u.test(ch) && !shelf?.asked.has(ch));
}

/** What a run's family is warmed with, besides its text: the characters people type. */
const TYPED = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');

/**
 * Prepare `family`'s own face for a run about to be edited, in the background (never
 * blocking typing): the run's text and the printable ASCII characters. Never prompts.
 */
export function warmFamilyFont(family: string, text: string): void {
  if (familyNeeds(family, text + TYPED)) void ensureFamilyFont(family, text + TYPED);
}

/**
 * Forget every prepared subset, so a newly opened document embeds only glyphs of its own
 * text (docs/spec/fonts.md, PDF editor). Text already drawn keeps the program it embedded.
 */
export function resetFallbackFonts(): void {
  familyShelves.clear();
  programShelves = new WeakMap();
  boxes = null;
}
