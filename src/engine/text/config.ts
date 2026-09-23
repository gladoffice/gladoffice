/**
 * Injection points for things the editor core must not know how to obtain
 * itself: the bundled fallback font and the user's installed fonts.
 */

export interface FallbackFontSource {
  bytes?: Uint8Array;
  url?: string;
  /** Persist downloaded font programs for subsequent offline sessions. */
  cache?: boolean;
  sha256?: string;
}

export interface LocalFontMeta {
  id: string;
  family: string;
  style: string;
  fullName: string;
  postscriptName: string;
}

export interface LocalFontProvider {
  list(): Promise<LocalFontMeta[]>;
  read(id: string): Promise<Uint8Array | null>;
}

let fallback: FallbackFontSource = {};
let cjkFallback: FallbackFontSource = {};
export type CjkRegion = 'SC' | 'TC' | 'JP';
let cjkRegion: CjkRegion = 'SC';
const regionalFonts = new Map<CjkRegion, FallbackFontSource>();
let rareHan: FallbackFontSource = {};
let localFonts: LocalFontProvider | null = null;

export function setFallbackFontSource(src: FallbackFontSource): void {
  fallback = { ...src };
}

export function getFallbackFontSource(): FallbackFontSource {
  return fallback;
}

export function setCjkFontSource(src: FallbackFontSource): void {
  cjkFallback = { ...src };
}

export function getCjkFontSource(): FallbackFontSource {
  return cjkFallback;
}

export function setRegionalFontSource(region: CjkRegion, source: FallbackFontSource): void {
  if (region === 'SC') setCjkFontSource(source);
  else regionalFonts.set(region, { ...source });
}
export function getRegionalFontSource(region: CjkRegion): FallbackFontSource {
  return region === 'SC' ? cjkFallback : regionalFonts.get(region) ?? cjkFallback;
}
export function setRareHanFontSource(source: FallbackFontSource): void { rareHan = { ...source }; }
export function getRareHanFontSource(): FallbackFontSource { return rareHan; }
export function setCjkRegion(region: CjkRegion): void { cjkRegion = region; }
export function getCjkRegion(): CjkRegion { return cjkRegion; }

export function setLocalFontProvider(provider: LocalFontProvider | null): void {
  localFonts = provider;
}

export function getLocalFontProvider(): LocalFontProvider | null {
  return localFonts;
}

/** Kept for ported code that prefixed asset URLs; assets are resolved through `FallbackFontSource.url` now. */
export const BASE_PATH = '';
