// SPDX-License-Identifier: Apache-2.0
/**
 * Injection points for things the editor core must not know how to obtain
 * itself: the fallback font programs, the font subsetter and the CJK region.
 */

export interface FontProgramCache {
  get(url: string): Promise<Uint8Array | undefined>;
  put(url: string, bytes: Uint8Array): Promise<void>;
  delete(url: string): Promise<void>;
}

export interface FallbackFontSource {
  /** A GladOffice family, read through `sfntBytes` (the regional CJK fallbacks). */
  family?: string;
  bytes?: Uint8Array;
  url?: string;
  /** Reads the program itself, where no address does: the command line keeps its own copy. */
  load?: () => Promise<Uint8Array | null>;
  /** A program that cannot be had is no failure: its characters are drawn as boxes. */
  optional?: boolean;
  /** Persist downloaded font programs for subsequent offline sessions. */
  cache?: FontProgramCache;
  sha256?: string;
}

let fallback: FallbackFontSource = {};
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

/** The Simplified Chinese source, which other regions fall back to. */
export function setCjkFontSource(src: FallbackFontSource): void {
  setRegionalFontSource('SC', src);
}

export function setRegionalFontSource(region: CjkRegion, source: FallbackFontSource): void {
  regionalFonts.set(region, { ...source });
}
export function getRegionalFontSource(region: CjkRegion): FallbackFontSource {
  return regionalFonts.get(region) ?? regionalFonts.get('SC') ?? {};
}
/**
 * The bundled metric-compatible faces (Carlito, Caladea, Liberation Sans, Serif, Mono)
 * by `<face>|<weight>` (400 or 700): an Office family the device gives no bytes for is
 * embedded from them (docs/spec/fonts.md, PDF editor).
 */
const officeFaces = new Map<string, FallbackFontSource>();
export function setOfficeFaceSource(
  face: string,
  weight: number,
  source: FallbackFontSource,
): void {
  officeFaces.set(`${face}|${weight}`, { ...source });
}
export function getOfficeFaceSource(face: string, weight: number): FallbackFontSource | undefined {
  return officeFaces.get(`${face}|${weight}`);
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

/** Loads harfbuzz-subset.wasm (a fetch from our origin by default; a file read in tests). */
type SubsetWasmSource = () => Promise<BufferSource>;
let subsetWasm: SubsetWasmSource | null = null;
export function setSubsetWasmSource(source: SubsetWasmSource): void {
  subsetWasm = source;
}
export function getSubsetWasmSource(): SubsetWasmSource | null {
  return subsetWasm;
}
