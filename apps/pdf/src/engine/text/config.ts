/**
 * Injection points for things the editor core must not know how to obtain
 * itself: the fallback font programs and the CJK region.
 */

export interface FontProgramCache {
  get(url: string): Promise<Uint8Array | undefined>;
  put(url: string, bytes: Uint8Array): Promise<void>;
  delete(url: string): Promise<void>;
}

export interface FallbackFontSource {
  bytes?: Uint8Array;
  url?: string;
  /** Persist downloaded font programs for subsequent offline sessions. */
  cache?: FontProgramCache;
  sha256?: string;
}

let fallback: FallbackFontSource = {};
let cjkFallback: FallbackFontSource = {};
export type CjkRegion = 'SC' | 'TC' | 'JP';
let cjkRegion: CjkRegion = 'SC';
const regionalFonts = new Map<CjkRegion, FallbackFontSource>();
let rareHan: FallbackFontSource = {};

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
  return region === 'SC' ? cjkFallback : (regionalFonts.get(region) ?? cjkFallback);
}
export function setRareHanFontSource(source: FallbackFontSource): void {
  rareHan = { ...source };
}
export function getRareHanFontSource(): FallbackFontSource {
  return rareHan;
}
export function setCjkRegion(region: CjkRegion): void {
  cjkRegion = region;
}
export function getCjkRegion(): CjkRegion {
  return cjkRegion;
}

/** Kept for ported code that prefixed asset URLs; assets are resolved through `FallbackFontSource.url` now. */
export const BASE_PATH = '';
