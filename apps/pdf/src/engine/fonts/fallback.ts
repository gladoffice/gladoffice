/** Shared font programs for editing, decorations and OCR. */
import {
  getCjkRegion,
  getRegionalFontSource,
  getRareHanFontSource,
  getFallbackFontSource,
  type CjkRegion,
  type FallbackFontSource,
} from '../text/config';
import { parseTrueTypeCmap } from '../text/charcode/CmapResolver';
import { sha256Hex } from '../text/util/sha256';

export const CJK_FONT_ASSET = 'fonts/NotoSansSC-Regular.ttf';
export const CJK_FONT_SOURCE: FallbackFontSource = {
  // Regular-weight instance of Noto Sans CJK 2.004; see scripts/build-cjk-font.py.
  sha256: 'f458e44ee905492527a5f5026db7101bbaf46595773f5b55162056a345ad661e',
  cache: true,
};
export const FONT_CACHE = 'gladoffice-pdf-fonts-v1';
export const REGIONAL_FONTS = {
  SC: { family: 'Noto Sans SC', asset: CJK_FONT_ASSET, sha256: CJK_FONT_SOURCE.sha256! },
  TC: {
    family: 'Noto Sans TC',
    asset: 'fonts/NotoSansTC-Regular.ttf',
    sha256: '32805175ca174350236ffa645d4a9238a1725ee6fd1b908c1f9a2272553cf8cd',
  },
  JP: {
    family: 'Noto Sans JP',
    asset: 'fonts/NotoSansJP-Regular.ttf',
    sha256: '83f6b9ca3ca5b1583c485738787e0d5f4f2665b2f7142017dac2478042e10db1',
  },
} as const;

export class FallbackFontError extends Error {
  constructor(readonly reason: 'download' | 'coverage') {
    super(
      reason === 'download'
        ? 'The Chinese/Japanese font could not be loaded. Connect to the internet and try again.'
        : 'The fallback font does not cover all of these characters.',
    );
  }
}

export interface FallbackFont {
  id: string;
  family: string;
  bytes: Uint8Array;
  coverage: Map<number, number>;
}

interface Entry {
  font?: FallbackFont;
  pending?: Promise<FallbackFont | null>;
}
const entries = new WeakMap<FallbackFontSource, Entry>();

function entryFor(source: FallbackFontSource): Entry {
  let entry = entries.get(source);
  if (!entry) entries.set(source, (entry = {}));
  return entry;
}

export function hasCjk(text: string): boolean {
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u.test(
    text,
  );
}

export function fontCovers(font: FallbackFont, text: string): boolean {
  return [...text].every((ch) => /\s/u.test(ch) || !!font.coverage.get(ch.codePointAt(0)!));
}

async function gunzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readProgram(source: FallbackFontSource): Promise<Uint8Array | null> {
  if (source.bytes?.length) return source.bytes;
  if (!source.url) return null;
  let cache: Cache | undefined;
  try {
    if (source.cache && typeof caches !== 'undefined') cache = await caches.open(FONT_CACHE);
  } catch {
    /* Storage may be unavailable in private browsing. */
  }
  const validate = (bytes: Uint8Array) =>
    bytes.length > 0 && (!source.sha256 || sha256Hex(bytes) === source.sha256);
  if (cache) {
    try {
      const hit = await cache.match(source.url);
      if (hit) {
        const bytes = new Uint8Array(await hit.arrayBuffer());
        if (validate(bytes)) return bytes;
        await cache.delete(source.url);
      }
    } catch {
      /* A cache failure must not prevent a network load. */
    }
  }
  const response = await fetch(source.url, {
    signal: AbortSignal.timeout(60_000),
    credentials: 'omit',
  });
  if (!response.ok) return null;
  let bytes: Uint8Array = new Uint8Array(await response.arrayBuffer());
  // Programs over the hosting size limit are served gzipped (RareHan.ttf.gz).
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzip(bytes);
  if (!validate(bytes)) return null;
  if (cache) {
    try {
      await cache.put(
        source.url,
        new Response(bytes.slice().buffer, { headers: { 'Content-Type': 'font/ttf' } }),
      );
    } catch {
      /* Quota exhaustion still permits using the font this session. */
    }
  }
  return bytes;
}

async function load(
  source: FallbackFontSource,
  id: string,
  family: string,
): Promise<FallbackFont | null> {
  const entry = entryFor(source);
  if (entry.font) return entry.font;
  if (entry.pending) return entry.pending;
  entry.pending = (async () => {
    try {
      const bytes = await readProgram(source);
      if (!bytes) return null;
      const coverage = parseTrueTypeCmap(bytes);
      if (!coverage?.size) return null;
      return (entry.font = { id, family, bytes, coverage });
    } catch {
      return null;
    }
  })();
  try {
    return await entry.pending;
  } finally {
    // Failed downloads can be retried, including after reconnecting.
    entry.pending = undefined;
  }
}

export async function preloadFallbackFontBytes(): Promise<Uint8Array | null> {
  return (await load(getFallbackFontSource(), '__unicode_fallback', 'Noto Sans'))?.bytes ?? null;
}

/** Select a loaded program that covers the complete word, never missing glyphs. */
export function fallbackFontFor(text: string): FallbackFont | null {
  for (const source of [
    getFallbackFontSource(),
    getRegionalFontSource(getCjkRegion()),
    getRareHanFontSource(),
  ]) {
    const font = entryFor(source).font;
    if (font && fontCovers(font, text)) return font;
  }
  return null;
}

export async function loadRegionalFont(region: CjkRegion): Promise<FallbackFont | null> {
  return load(
    getRegionalFontSource(region),
    `__cjk_fallback_${region}`,
    REGIONAL_FONTS[region].family,
  );
}

/** Split a word only where its characters need different loaded font programs. */
export function fallbackSegments(text: string): string[] {
  if (fallbackFontFor(text)) return [text];
  const chunks: { text: string; id: string | undefined }[] = [];
  for (const ch of text) {
    const id = fallbackFontFor(ch)?.id;
    const last = chunks[chunks.length - 1];
    if (last && last.id === id) last.text += ch;
    else chunks.push({ text: ch, id });
  }
  return chunks.map((part) => part.text);
}

export async function ensureFontsForText(text: string): Promise<void> {
  if ([...text].every((ch) => ch.codePointAt(0)! < 128)) return;
  await preloadFallbackFontBytes();
  if (hasCjk(text)) {
    const font = await loadRegionalFont(getCjkRegion());
    if (!font) throw new FallbackFontError('download');
  }
  const covered = () => [...text].every((ch) => /\s/u.test(ch) || !!fallbackFontFor(ch));
  if (covered()) return;
  if (hasCjk(text)) {
    const source = getRareHanFontSource();
    if (source.bytes || source.url) {
      if (!(await load(source, '__rare_han', 'GladOffice Rare Han')))
        throw new FallbackFontError('download');
    }
  }
  if (!covered()) throw new FallbackFontError('coverage');
}
