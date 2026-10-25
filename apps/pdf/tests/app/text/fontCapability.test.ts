// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import { describe, expect, it, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import '../../engine/helpers/pdfium';
import { loadFontPackage, repoFont, serveOwnOrigin } from '../../engine/helpers/ownOrigin';
import {
  canToggleItalic,
  fallbackFamilyFor,
  fallbackFontIdFor,
  italicCapability,
} from '@/engine/text/util/fontCapability';
import { listAllDeviceFonts, resetDeviceFonts, type DeviceFont } from '@gladoffice/fonts/device';
import { canEmbedFamily, ensureFamilyFont, resetFallbackFonts } from '@/engine/fonts/fallback';

// The editor used to answer "make this italic" for ANY font by swapping the run
// wholesale to Helvetica-Oblique. For a document set in Calibri that is not
// italic, it is losing the typeface - and it happened silently, because the
// toolbar had no way to say the change was impossible.
//
// The same blind spot cost subset-embedded runs their face on every edit:
// helveticaVariantFor threw the family name away, so the device-font emit path
// (which needs the real family) could never fire, even with the face installed.

const CALIBRI: DeviceFont[] = [
  {
    family: 'Calibri',
    fullName: 'Calibri',
    style: 'Regular',
    postscriptName: 'Calibri',
  },
  {
    family: 'Calibri',
    fullName: 'Calibri Italic',
    style: 'Italic',
    postscriptName: 'Calibri-Italic',
  },
];

/** An installed family with no italic cut at all. */
const STENCIL: DeviceFont[] = [
  {
    family: 'Stencil',
    fullName: 'Stencil',
    style: 'Regular',
    postscriptName: 'Stencil',
  },
];

const carlito = repoFont('Carlito-Regular.ttf');

function stubQueryLocalFonts(fonts: DeviceFont[] | null): void {
  const w = window as unknown as { queryLocalFonts?: unknown };
  if (fonts === null) {
    delete w.queryLocalFonts;
    return;
  }
  w.queryLocalFonts = vi.fn(async () =>
    fonts.map((font) => ({ ...font, blob: async () => new Blob([carlito.slice()]) })),
  );
}

beforeAll(loadFontPackage, 120_000);
beforeEach(() => {
  resetDeviceFonts();
  resetFallbackFonts();
  stubQueryLocalFonts(null);
});
afterEach(() => vi.unstubAllGlobals());

describe('italicCapability', () => {
  it('flips a base-14 family in place', () => {
    expect(italicCapability('base14:Helvetica', true, null)).toEqual({
      family: 'Helvetica-Oblique',
      source: 'base14',
    });
    expect(italicCapability('base14:Times-BoldItalic', false, null)).toEqual({
      family: 'Times-Bold',
      source: 'base14',
    });
  });

  it('refuses an embedded family with no device fonts loaded', () => {
    expect(italicCapability('pdf:4242:Calibri', true, null).family).toBeNull();
  });

  it('refuses a subset family whose installed face has no italic cut', () => {
    expect(italicCapability('pdf:4242:Stencil', true, STENCIL).family).toBeNull();
  });

  it("uses the installed italic cut of the run's own family", () => {
    expect(italicCapability('pdf:4242:Calibri', true, CALIBRI)).toEqual({
      family: 'Calibri Italic',
      source: 'device',
    });
  });

  it('never substitutes a different typeface', () => {
    // The whole point: Calibri does not become Helvetica just to look slanted.
    const cap = italicCapability('pdf:4242:Calibri', true, STENCIL);
    expect(cap.family).toBeNull();
    expect(cap.source).toBeNull();
  });
});

describe('canToggleItalic', () => {
  it('is false for an empty selection', () => {
    expect(canToggleItalic([], CALIBRI)).toBe(false);
  });

  it('needs EVERY run to be capable', () => {
    expect(canToggleItalic(['base14:Helvetica', 'base14:Times-Roman'], null)).toBe(true);
    expect(canToggleItalic(['base14:Helvetica', 'pdf:1:Stencil'], STENCIL)).toBe(false);
  });
});

describe('fallbackFamilyFor', { timeout: 30_000 }, () => {
  it('falls back to Helvetica when the family is not installed', () => {
    expect(fallbackFamilyFor('pdf:4242:Calibri')).toBe('Helvetica');
    expect(fallbackFontIdFor('Helvetica')).toBe('base14:Helvetica');
  });

  it('keeps a subset family whose real face is loaded', async () => {
    serveOwnOrigin();
    stubQueryLocalFonts(CALIBRI);
    await listAllDeviceFonts();
    expect(await ensureFamilyFont('Calibri', 'Hello')).toBeNull();

    // Completing the subset now costs the document nothing: the edit re-emits
    // in a subset of Calibri's real face rather than Helvetica.
    expect(fallbackFamilyFor('pdf:4242:Calibri')).toBe('Calibri');
    expect(fallbackFontIdFor('Calibri')).toBe('device:Calibri');
  });

  it('does not forget the face on the NEXT edit', async () => {
    serveOwnOrigin();
    stubQueryLocalFonts(CALIBRI);
    await listAllDeviceFonts();
    await ensureFamilyFont('Calibri', 'Hello');

    // The id an edit leaves behind must still resolve to the same real family.
    const nextId = fallbackFontIdFor(fallbackFamilyFor('pdf:4242:Calibri'));
    expect(fallbackFamilyFor(nextId)).toBe('Calibri');
  });
});

describe('canEmbedFamily', () => {
  it("completes the document's own families from a GladOffice or listed device face, exactly", async () => {
    expect(canEmbedFamily('Calibri')).toBe(false);
    stubQueryLocalFonts(CALIBRI);
    await listAllDeviceFonts();
    expect(canEmbedFamily('Calibri')).toBe(true);
    expect(canEmbedFamily('Inter')).toBe(true);
    expect(canEmbedFamily('Helvetica')).toBe(false);
    expect(canEmbedFamily('SomeFontNobodyHas')).toBe(false);
  });
});
