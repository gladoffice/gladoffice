// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import { familyOf, flipItalic, isItalicFamily } from '@/engine/text/util/fontFamily';
import { helveticaVariantFor } from '@/engine/text/util/helveticaVariant';
import {
  deviceFonts,
  faceStyleFlags,
  pickLocalFontFace,
  splitRequested,
  type DeviceFont,
} from '@gladoffice/fonts/device';
import { familyFontReady } from '@/engine/fonts/fallback';

// Whether a style change is actually possible for a run's face, and in which
// family. The toolbar asks before offering the control: replacing a document's
// own typeface with Helvetica-Oblique is not "making it italic", it is losing
// the font.

export type StyleSource = 'base14' | 'device';

export interface StyleCapability {
  /** Family to emit, or null when nothing available can render the style. */
  family: string | null;
  source: StyleSource | null;
}

const NONE: StyleCapability = { family: null, source: null };

/** The installed face for `family` in the requested style, or null. */
function deviceFaceFor(fonts: DeviceFont[], family: string, italic: boolean): string | null {
  const req = splitRequested(family);
  if (!req.family) return null;
  const wanted = [req.family, req.bold ? 'Bold' : '', italic ? 'Italic' : '']
    .filter(Boolean)
    .join(' ');
  const face = pickLocalFontFace(fonts, wanted);
  if (!face) return null;
  // pickLocalFontFace always returns SOMETHING from a matching family, so the
  // style has to be checked: a family with no italic cut answers with upright.
  const flags = faceStyleFlags(face);
  if (flags.italic !== italic) return null;
  return wanted;
}

/**
 * Which family gives `fontId` its italic cut (or its upright one back).
 *
 * base-14 flips in place. Anything else - an embedded or subset face - needs a
 * device font of the same family that genuinely carries the style, which only
 * exists once the user has loaded their device fonts.
 */
export function italicCapability(
  fontId: string,
  italic: boolean,
  fonts: DeviceFont[] | null = deviceFonts(),
): StyleCapability {
  const family = familyOf(fontId);
  if (!family) return NONE;
  const flipped = flipItalic(family, italic);
  if (flipped) return { family: flipped, source: 'base14' };
  if (!fonts || fonts.length === 0) return NONE;
  const device = deviceFaceFor(fonts, family, italic);
  return device ? { family: device, source: 'device' } : NONE;
}

/** Whether every one of these runs can be flipped to the other italic state. */
export function canToggleItalic(
  fontIds: string[],
  fonts: DeviceFont[] | null = deviceFonts(),
): boolean {
  if (fontIds.length === 0) return false;
  // Deduped: each miss costs a linear scan of every installed face, and a
  // select-all hands this thousands of runs sharing a handful of fonts - on
  // every keystroke, because the toolbar state is derived from the snapshot.
  return [...new Set(fontIds)].every(
    (id) => italicCapability(id, !isItalicFamily(id), fonts).family !== null,
  );
}

/**
 * The family an edited run re-emits in once its own font cannot author the
 * glyph the user typed.
 *
 * A subset-embedded face only carries the characters the original document
 * used, so typing a new letter drops out of the reuse path. Mapping the run
 * straight to Helvetica there costs the document its typeface for the sake of
 * one character; when the real family is a GladOffice font or an installed one the
 * user granted, completing the subset from that face keeps it.
 */
export function fallbackFamilyFor(fontId: string): string {
  const family = familyOf(fontId);
  // Readiness IS the opt-in: subsets only exist for a family the user chose, or
  // one whose edits were prepared from its GladOffice or granted device face.
  if (family && familyFontReady(family)) return family;
  return helveticaVariantFor(fontId);
}

/**
 * The font id a run takes on once it re-emits in `family`.
 *
 * Tagging a device family `base14:` is what made the NEXT edit forget it - the
 * prefix is how {@link fallbackFamilyFor} recognises a face worth keeping.
 */
export function fallbackFontIdFor(family: string): string {
  return `${familyFontReady(family) ? 'device' : 'base14'}:${family}`;
}
