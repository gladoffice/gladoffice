// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../engine/helpers/pdfium';
import { loadFontPackage, repoFont, serveOwnOrigin } from '../../engine/helpers/ownOrigin';
import { makeFixture } from '../../engine/helpers/fixtures';
import { resetDeviceFonts } from '@gladoffice/fonts/device';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { readBytes, readI32, readUtf16, readUtf8, withAlloc } from '@/engine/pdfium/memory';
import { openForEditing, readPage, serialize } from '@/engine/text/session';
import { SetFontFamilyCommand } from '@/engine/text/commands/SetFontFamilyCommand';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { parseTrueTypeCmap } from '@/engine/text/charcode/CmapResolver';
import {
  setCjkRegion,
  setFallbackFontSource,
  setRareHanFontSource,
  setRegionalFontSource,
} from '@/engine/text/config';
import { ensureFamilyFont, ensureFontsForText, resetFallbackFonts } from '@/engine/fonts/fallback';
import { configureFonts } from '@/web/fonts';

const FPDF_PAGEOBJ_TEXT = 1;

interface EmbeddedFont {
  baseFont: string;
  text: string;
  program: Uint8Array;
}

/** Every text object's font program, with the text it draws. */
function embeddedFonts(doc: PdfDocument, index: number): EmbeddedFont[] {
  const m = doc.m;
  const page = doc.page(index);
  const out: EmbeddedFont[] = [];
  const textPage = m.FPDFText_LoadPage(page);
  try {
    for (let i = 0; i < m.FPDFPage_CountObjects(page); i++) {
      const obj = m.FPDFPage_GetObject(page, i);
      if (m.FPDFPageObj_GetType(obj) !== FPDF_PAGEOBJ_TEXT) continue;
      const font = m.FPDFTextObj_GetFont(obj);
      const length = withAlloc(m, 4, (len) =>
        m.FPDFFont_GetFontData(font, 0, 0, len) ? readI32(m, len) : 0,
      );
      out.push({
        baseFont: readUtf8(m, (buf, len) => m.FPDFFont_GetBaseFontName(font, buf, len)),
        text: readUtf16(m, (buf, len) => m.FPDFTextObj_GetText(obj, textPage, buf, len)),
        program: withAlloc(m, Math.max(1, length), (buf) =>
          withAlloc(m, 4, (len) => {
            m.FPDFFont_GetFontData(font, buf, length, len);
            return readBytes(m, buf, length);
          }),
        ),
      });
    }
  } finally {
    m.FPDFText_ClosePage(textPage);
  }
  return out;
}

/** The code points a font program maps (its cmap). */
const mapped = (program: Uint8Array) => [...(parseTrueTypeCmap(program)?.keys() ?? [])];

function grantDeviceFonts(faces: unknown[]): void {
  Object.defineProperty(window, 'queryLocalFonts', {
    value: vi.fn(async () => faces),
    configurable: true,
  });
  Object.defineProperty(navigator, 'permissions', {
    value: { query: async () => ({ state: 'granted' }) },
    configurable: true,
  });
}

beforeAll(loadFontPackage, 120_000);
beforeEach(() => {
  resetDeviceFonts();
  resetFallbackFonts();
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as { queryLocalFonts?: unknown }).queryLocalFonts;
  setCjkRegion('SC');
  for (const region of ['SC', 'TC', 'JP'] as const) setRegionalFontSource(region, {});
  setFallbackFontSource({});
  setRareHanFontSource({});
});

// WOFF2 decoding and the subsetter's first load take seconds on a busy machine
describe('PDF editor fonts', { timeout: 30_000 }, () => {
  it('the PDF editor embeds a subset of an GladOffice or device font, never the whole file', async () => {
    serveOwnOrigin();
    const carlito = repoFont('Carlito-Regular.ttf');
    grantDeviceFonts([
      {
        family: 'Device Sans',
        style: 'Regular',
        fullName: 'Device Sans Regular',
        postscriptName: 'Carlito',
        blob: async () => new Blob([carlito.slice()]),
      },
    ]);
    const session = await openForEditing(await makeFixture('text'));
    const run = readPage(session.store, 0).runs[0]!;
    const page = session.doc.page(0);
    expect(run.text).toBe('Hello GladOffice PDF');
    const [first, second] = ['Hello One', 'True PDF'];
    session.store.dispatch(new InsertTextCommand({ pageIndex: 0, x: 72, y: 600, text: second }));
    session.store.dispatch(new InsertTextCommand({ pageIndex: 0, x: 72, y: 500, text: first }));
    const runs = readPage(session.store, 0).runs.filter((r) => r.text !== run.text);
    const choices: Array<[string, string]> = [
      ['Inter', runs.find((r) => r.text === first)!.id],
      ['Device Sans', runs.find((r) => r.text === second)!.id],
    ];
    for (const [family, runId] of choices) {
      const text = page.findRun(runId)!.text;
      expect(await ensureFamilyFont(family, text)).toBeNull();
      session.store.dispatch(new SetFontFamilyCommand({ pageIndex: 0, runId, nextFamily: family }));
      expect(page.findRun(runId)!.fontId).toBe(`device:${family}`);
    }
    const reopened = await PdfDocument.open(await serialize(session.doc));
    try {
      expect(extractPageText(reopened, 0)).toContain('Hello One');
      const fonts = embeddedFonts(reopened, 0);
      const inter = fonts.filter((f) => /Inter/.test(f.baseFont));
      const device = fonts.filter((f) => /Carlito/.test(f.baseFont));
      expect(inter.length).toBeGreaterThan(0);
      expect(device.length).toBeGreaterThan(0);
      for (const font of [...inter, ...device]) {
        // only the characters the text draws, not the face's whole character set
        const chars = new Set([...first, ...second].map((ch) => ch.codePointAt(0)!));
        expect(mapped(font.program).every((cp) => chars.has(cp))).toBe(true);
      }
      // a few kilobytes, where the device file is hundreds
      for (const font of device) expect(font.program.length).toBeLessThan(carlito.length / 10);
      expect(inter.map((f) => f.text).join('')).toContain('Hello');
    } finally {
      reopened.dispose();
      session.store.clearDocument();
      session.pdf.dispose();
    }
  });

  it("the PDF editor's CJK fallback comes from the GladOffice Noto families", async () => {
    const requested = serveOwnOrigin();
    configureFonts();
    for (const [region, name] of [
      ['SC', 'NotoSansSC'],
      ['TC', 'NotoSansTC'],
      ['JP', 'NotoSansJP'],
    ] as const) {
      setCjkRegion(region);
      const text = '骨文字';
      await ensureFontsForText(text);
      const session = await openForEditing(await makeFixture('text'));
      readPage(session.store, 0);
      session.store.dispatch(new InsertTextCommand({ pageIndex: 0, x: 50, y: 500, text }));
      const reopened = await PdfDocument.open(await serialize(session.doc));
      try {
        expect(extractPageText(reopened, 0)).toContain(text);
        const cjk = embeddedFonts(reopened, 0).filter((f) => f.baseFont.includes(name));
        expect(cjk.map((f) => f.text).join('')).toBe(text);
        // subsets of the GladOffice family's own files: only the characters drawn, plus the
        // space every subset keeps for shaped text (fonts.md, Script fallback › PDF)
        for (const font of cjk) {
          expect(
            mapped(font.program).every(
              (cp) => cp === 0x20 || text.includes(String.fromCodePoint(cp)),
            ),
          ).toBe(true);
        }
      } finally {
        reopened.dispose();
        session.store.clearDocument();
        session.pdf.dispose();
      }
    }
    // read from the GladOffice font files on our origin, never a bundled TrueType file
    expect(requested.some((url) => /notosans(sc|tc|jp)\/[0-9a-f]+\.woff2/.test(url))).toBe(true);
    expect(requested.some((url) => /NotoSans(SC|TC|JP)-Regular/.test(url))).toBe(false);
  });
});
