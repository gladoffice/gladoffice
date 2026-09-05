/**
 * Injection points for things the editor core must not know how to obtain
 * itself: the bundled fallback font and the user's installed fonts.
 */

export interface FallbackFontSource {
  bytes?: Uint8Array;
  url?: string;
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
let localFonts: LocalFontProvider | null = null;

export function setFallbackFontSource(src: FallbackFontSource): void {
  fallback = { ...src };
}

export function getFallbackFontSource(): FallbackFontSource {
  return fallback;
}

export function setLocalFontProvider(provider: LocalFontProvider | null): void {
  localFonts = provider;
}

export function getLocalFontProvider(): LocalFontProvider | null {
  return localFonts;
}

/** Kept for ported code that prefixed asset URLs; assets are resolved through `FallbackFontSource.url` now. */
export const BASE_PATH = '';
