// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Installed-font access lives in @gladoffice/fonts (device.ts) since the shared font system
// (docs/spec/fonts.md); this module keeps the PDF editor's names, its once-per-session
// query and its bundled fonts until the editor switches to the shared picker and
// sfntBytes. Every entry point degrades to null instead of throwing.
import {
  canListAllDeviceFonts,
  deviceFontFile,
  listAllDeviceFonts,
  normaliseName,
  pickLocalFontFace,
  resetDeviceFonts,
  type DeviceFont,
  type DeviceFontFamily,
} from '@gladoffice/fonts/device';

export {
  faceStyleFlags,
  groupByFamily,
  pickLocalFontFace,
  splitRequested,
  type RequestedFace,
} from '@gladoffice/fonts/device';

export type LocalFont = DeviceFont;
export type LocalFontFamily = DeviceFontFamily;

/** Feature detection only - never prompts and has no side effects. */
export const isLocalFontAccessSupported = canListAllDeviceFonts;

let resolved: LocalFont[] | null = null;
let pending: Promise<LocalFont[] | null> | null = null;
const listeners = new Set<() => void>();

/** The installed faces, or null. Memoised so the prompt fires at most once. */
export function listLocalFonts(): Promise<LocalFont[] | null> {
  pending ??= listAllDeviceFonts().then((fonts) => {
    if (fonts) {
      resolved = fonts;
      for (const listener of [...listeners]) listener();
    }
    return fonts;
  });
  return pending;
}

/**
 * The faces {@link listLocalFonts} has already resolved, or null.
 *
 * Never prompts and never awaits, so render-time callers (a toolbar deciding
 * whether italic is even possible) can read the list without granting
 * themselves permission the user has not given. Reference-stable, so it is a
 * valid `useSyncExternalStore` snapshot.
 */
export function loadedLocalFonts(): LocalFont[] | null {
  return resolved;
}

/** Fires once the device fonts resolve, so derived UI state can recompute. */
export function subscribeLocalFonts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Drops the memoised result. Exists for tests. */
export function resetLocalFontsCache(): void {
  pending = null;
  resolved = null;
  resetDeviceFonts();
  bytesByFamily.clear();
  bytesPending.clear();
}

const bytesByFamily = new Map<string, Uint8Array>();
const bytesPending = new Map<string, Promise<Uint8Array | null>>();

/** Already-read bytes for a family, or null. Never prompts, never awaits. */
export function getLocalFontBytes(family: string): Uint8Array | null {
  return bytesByFamily.get(normaliseName(family)) ?? null;
}

// The font file bytes behind a family name, cached for the session. Null when
// unsupported, denied, unmatched, or unreadable - never throws.
export async function loadLocalFontBytes(family: string): Promise<Uint8Array | null> {
  const key = normaliseName(family);
  if (!key) return null;
  const cached = bytesByFamily.get(key);
  if (cached) return cached;
  const inFlight = bytesPending.get(key);
  if (inFlight) return inFlight;
  const job = (async (): Promise<Uint8Array | null> => {
    const bundled = bundledFontLoaders.get(key);
    if (bundled) {
      const bytes = await bundled();
      if (bytes) bytesByFamily.set(key, bytes);
      return bytes;
    }
    const fonts = await listLocalFonts();
    if (!fonts) return null;
    const picked = pickLocalFontFace(fonts, family);
    const bytes = picked ? await deviceFontFile(picked) : null;
    if (bytes) bytesByFamily.set(key, bytes);
    return bytes;
  })();
  bytesPending.set(key, job);
  try {
    return await job;
  } finally {
    // Only successes are cached: a transient blob failure must not disable
    // this family for the rest of the session.
    bytesPending.delete(key);
  }
}

const bundledFontLoaders = new Map<string, () => Promise<Uint8Array | null>>();
export function registerBundledFont(family: string, load: () => Promise<Uint8Array | null>): void {
  bundledFontLoaders.set(normaliseName(family), load);
}
