// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../engine/helpers/pdfium';
import { loadFontPackage, repoFont, serveOwnOrigin } from '../../engine/helpers/ownOrigin';
import { resetDeviceFonts } from '@gladoffice/fonts/device';
import { configureFonts } from '@/web/fonts';
import {
  canEmbedFamily,
  ensureFamilyFont,
  ensureFontsForText,
  fallbackFontFor,
  fallbackReady,
  familyFontFor,
  familyNeeds,
  fallbackSegments,
  resetFallbackFonts,
} from '@/engine/fonts/fallback';
import { openForEditing, readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { SetFontFamilyCommand } from '@/engine/text/commands/SetFontFamilyCommand';
import { collectMemberPtrs } from '@/engine/text/commands/editTextHelpers';
import { makeFixture } from '../../engine/helpers/fixtures';

// The chosen family's subsets (docs/spec/fonts.md, PDF editor): prepared before an
// edit, grown file by file, never read from a device without the user's grant.

function deviceAccess(bytes: Uint8Array, state: PermissionState = 'granted') {
  const query = vi.fn(async () => [
    {
      family: 'Device Sans',
      style: 'Regular',
      fullName: 'Device Sans Regular',
      postscriptName: 'Carlito',
      blob: async () => new Blob([bytes.slice()]),
    },
  ]);
  Object.defineProperty(window, 'queryLocalFonts', { value: query, configurable: true });
  Object.defineProperty(navigator, 'permissions', {
    value: { query: async () => ({ state }) },
    configurable: true,
  });
  return query;
}

/** A copy of a single font with its OS/2 `fsType` set. */
function withFsType(font: Uint8Array, fsType: number): Uint8Array {
  const out = font.slice();
  const v = new DataView(out.buffer);
  for (let t = 0; t < v.getUint16(4); t++) {
    const entry = 12 + 16 * t;
    if (String.fromCharCode(...out.subarray(entry, entry + 4)) === 'OS/2')
      v.setUint16(v.getUint32(entry + 8) + 8, fsType);
  }
  return out;
}

beforeAll(loadFontPackage, 120_000);
beforeEach(() => {
  resetDeviceFonts();
  resetFallbackFonts();
  serveOwnOrigin();
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as { queryLocalFonts?: unknown }).queryLocalFonts;
});

// WOFF2 decoding and the subsetter's first load take seconds on a busy machine
describe('family subsets', { timeout: 30_000 }, () => {
  it('a device font is read only after the user granted access, never with a prompt', async () => {
    const query = deviceAccess(repoFont('Carlito-Regular.ttf'), 'prompt');
    expect(await ensureFamilyFont('Device Sans', 'Hi')).toBe('unavailable');
    expect(query).not.toHaveBeenCalled();
    expect(familyFontFor('Device Sans', 'Hi')).toBeNull();
  });

  it('a device font whose license forbids embedding is refused, and stays refused', async () => {
    deviceAccess(withFsType(repoFont('Carlito-Regular.ttf'), 0x0002));
    expect(await ensureFamilyFont('Device Sans', 'Hi')).toBe('restricted-license');
    expect(await ensureFamilyFont('Device Sans', 'Ho')).toBe('restricted-license');
    expect(familyNeeds('Device Sans', 'Ho')).toBe(false);
  });

  it('a subset grows with new characters; text already drawn keeps its program', async () => {
    expect(await ensureFamilyFont('Inter', 'Hello')).toBeNull();
    const first = familyFontFor('Inter', 'Hello')!;
    expect(familyFontFor('Inter', 'Help')).toBeNull();
    expect(familyNeeds('Inter', 'Help')).toBe(true);
    expect(await ensureFamilyFont('Inter', 'Help')).toBeNull();
    expect(familyNeeds('Inter', 'Help')).toBe(false);
    const grown = familyFontFor('Inter', 'HelloHelp')!;
    expect(grown.id).not.toBe(first.id);
    // a standard PDF font needs no subset
    expect(await ensureFamilyFont('Helvetica', 'Hello')).toBeNull();
    expect(familyNeeds('Helvetica', 'Hello')).toBe(false);
  });

  it("text across a GladOffice family's files is one object per file, and only the grown file is cut again", async () => {
    expect(await ensureFamilyFont('Inter', 'Hi Привет')).toBeNull();
    expect(fallbackSegments('HiПривет', 'Inter')).toEqual(['Hi', 'Привет']);
    const latin = familyFontFor('Inter', 'Hi')!;
    const cyrillic = familyFontFor('Inter', 'Привет')!;
    expect(latin.id).not.toBe(cyrillic.id);
    expect(await ensureFamilyFont('Inter', 'Жук')).toBeNull();
    expect(familyFontFor('Inter', 'Hi')!.id).toBe(latin.id);
    expect(familyFontFor('Inter', 'ПриветЖук')!.id).not.toBe(cyrillic.id);
  });

  it('Chinese added to bold text is bold', async () => {
    configureFonts();
    const session = await openForEditing(await makeFixture('text'));
    readPage(session.store, 0);
    const insert = new InsertTextCommand({ pageIndex: 0, x: 50, y: 500, text: 'Total' });
    session.store.dispatch(insert);
    const at = { pageIndex: 0, runId: insert.insertedRunId! };
    session.store.dispatch(new SetFontFamilyCommand({ ...at, nextFamily: 'Helvetica-Bold' }));
    // the regular one is there already, from text typed elsewhere
    await ensureFontsForText('合计');
    expect(fallbackReady('合', 'Helvetica-Bold')).toBe(false);
    await ensureFontsForText('合计', 'Helvetica-Bold');
    expect(fallbackReady('合', 'Helvetica-Bold')).toBe(true);
    session.store.dispatch(new EditTextCommand({ ...at, nextText: 'Total 合计' }));
    const bold = fallbackFontFor('合', 'Helvetica-Bold')!;
    expect(bold.family).toBe('Noto Sans SC Bold');
    expect(fallbackFontFor('合')!.family).toBe('Noto Sans SC');
    const run = session.doc.page(0).runs.find((r) => r.id === at.runId)!;
    const fonts = collectMemberPtrs(run).map((ptr) => session.doc.module.FPDFTextObj_GetFont(ptr));
    expect(fonts).toContain(session.doc.ownedFont(bold.id)!.pointer);
    session.store.clearDocument();
    session.pdf.dispose();
  });

  it('the PDF editor embeds the metric-compatible face for an Office family the device does not give', async () => {
    configureFonts();
    // installed perhaps, but without access the device gives no bytes: never a prompt
    const query = deviceAccess(repoFont('Carlito-Regular.ttf'), 'prompt');
    expect(canEmbedFamily('Calibri')).toBe(true);
    expect(await ensureFamilyFont('Calibri', 'Hi')).toBeNull();
    expect(query).not.toHaveBeenCalled();
    const font = familyFontFor('Calibri', 'Hi')!;
    expect(font.family).toBe('Calibri');
    expect(font.coverage.get('H'.codePointAt(0)!)).toBeGreaterThan(0);
    // a subset, never the whole face
    expect(font.bytes.length).toBeLessThan(repoFont('Carlito-Regular.ttf').length / 4);
    // the family of a bold run says so, and its letters are completed from the bold face
    expect(canEmbedFamily('Calibri Bold')).toBe(true);
    expect(await ensureFamilyFont('Calibri Bold', 'Hi')).toBeNull();
    const bold = familyFontFor('Calibri Bold', 'Hi')!;
    expect(bold.bytes).not.toEqual(font.bytes);
    expect(canEmbedFamily('Noto Sans Bold')).toBe(true);
    // an italic run's letters come from the italic face, or upright from a family that has none
    for (const [family, upright] of [
      ['Calibri Italic', font],
      ['Calibri Bold Italic', bold],
    ] as const) {
      expect(canEmbedFamily(family)).toBe(true);
      expect(await ensureFamilyFont(family, 'Hi')).toBeNull();
      expect(familyFontFor(family, 'Hi')!.bytes).toEqual(upright.bytes);
    }
    expect(await ensureFamilyFont('Inter', 'Hi')).toBeNull();
    expect(await ensureFamilyFont('Inter Italic', 'Hi')).toBeNull();
    expect(familyFontFor('Inter Italic', 'Hi')!.bytes).not.toEqual(
      familyFontFor('Inter', 'Hi')!.bytes,
    );
    // a family with no metric-compatible face still falls back to a standard PDF font
    expect(await ensureFamilyFont('Mystery Grotesk', 'Hi')).toBe('unavailable');
  });
});
