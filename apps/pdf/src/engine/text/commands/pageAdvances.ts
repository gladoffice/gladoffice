// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Modified by GladOffice.
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';

// Per-page cache of each char's ON-PAGE rendered advance (per em), keyed
// pagePtr -> fontPtr -> unicode -> advanceEm.
const onPageAdvCache = new Map<number, Map<number, Map<number, number>>>();

interface LooseBoxModule {
  FPDFText_LoadPage?: (page: number) => number;
  FPDFText_ClosePage?: (tp: number) => void;
  FPDFText_CountChars?: (tp: number) => number;
  FPDFText_GetUnicode?: (tp: number, i: number) => number;
  FPDFText_GetTextObject?: (tp: number, i: number) => number;
  FPDFTextObj_GetFont?: (obj: number) => number;
  FPDFText_GetFontSize?: (tp: number, i: number) => number;
  FPDFText_GetLooseCharBox?: (tp: number, i: number, rect: number) => boolean;
  FPDFText_GetCharOrigin?: (tp: number, i: number, x: number, y: number) => boolean;
}

// A measured advance below this many ems is treated as an ink box mistaken for
// an advance - that collapse is what stacked Type 3 glyphs onto each other.
//
// This is a deliberate trade-off, not a safe floor: real faces do go under it
// (Garamond's "i" is 0.177em), and such a glyph falls through to an estimated
// metric that can be ~25% wide. Lowering the threshold is not the fix - the
// Type 3 ink boxes it exists to reject measure about 0.12em, so there is no
// gap between the two populations to separate them cleanly.
const MIN_PLAUSIBLE_ADVANCE_EM = 0.18;
// Above this, the "advance" swallowed a word gap or a Td jump.
const MAX_PLAUSIBLE_ADVANCE_EM = 2;

/** Baseline origin of char `idx` in page points, or null when unreadable. */
function charOriginPt(
  m: WrappedPdfiumModule,
  tp: number,
  idx: number,
): { x: number; y: number } | null {
  const mod = m as unknown as LooseBoxModule;
  if (!mod.FPDFText_GetCharOrigin) return null;
  // FPDFText_GetCharOrigin takes two double* out-params.
  const buf = m.pdfium.wasmExports.malloc(16);
  try {
    if (!mod.FPDFText_GetCharOrigin(tp, idx, buf, buf + 8)) return null;
    return {
      x: m.pdfium.getValue(buf, 'double'),
      y: m.pdfium.getValue(buf + 8, 'double'),
    };
  } catch {
    return null;
  } finally {
    m.pdfium.wasmExports.free(buf);
  }
}

interface Axis {
  scale: number;
  cos: number;
  sin: number;
}
const UPRIGHT: Axis = { scale: 1, cos: 1, sin: 0 };

/**
 * The scale and direction of char `idx` on the page (upright when unreadable). The matrix of its
 * object would leave out the one of a form XObject around it.
 */
function axisOf(m: WrappedPdfiumModule, tp: number, idx: number): Axis {
  const buf = m.pdfium.wasmExports.malloc(6 * 4);
  try {
    if (!m.FPDFText_GetMatrix(tp, idx, buf)) return UPRIGHT;
    const a = m.pdfium.getValue(buf, 'float');
    const b = m.pdfium.getValue(buf + 4, 'float');
    const scale = Math.hypot(a, b);
    return scale > 0 ? { scale, cos: a / scale, sin: b / scale } : UPRIGHT;
  } catch {
    return UPRIGHT;
  } finally {
    m.pdfium.wasmExports.free(buf);
  }
}

/** The width of char `idx` along its line: its box is upright, also round a turned letter. */
function looseBoxAdvancePt(
  m: WrappedPdfiumModule,
  tp: number,
  idx: number,
  { cos, sin }: Axis,
): number | null {
  const turn = cos * cos - sin * sin;
  // near 45° the sides of the box do not tell the width
  if (Math.abs(turn) < 0.05) return null;
  const mod = m as unknown as LooseBoxModule;
  if (!mod.FPDFText_GetLooseCharBox) return null;
  const buf = m.pdfium.wasmExports.malloc(16); // FS_RECT = 4 floats {left, top, right, bottom}
  try {
    if (!mod.FPDFText_GetLooseCharBox(tp, idx, buf)) return null;
    const [left, top, right, bottom] = [0, 4, 8, 12].map((at) =>
      m.pdfium.getValue(buf + at, 'float'),
    ) as [number, number, number, number];
    const width = ((right - left) * Math.abs(cos) - (top - bottom) * Math.abs(sin)) / turn;
    return width > 0 ? width : null;
  } catch {
    return null;
  } finally {
    m.pdfium.wasmExports.free(buf);
  }
}

function buildOnPageAdvMap(
  m: WrappedPdfiumModule,
  pagePtr: number,
): Map<number, Map<number, number>> {
  const mod = m as unknown as LooseBoxModule;
  const out = new Map<number, Map<number, number>>();
  if (
    !mod.FPDFText_LoadPage ||
    !mod.FPDFText_CountChars ||
    !mod.FPDFText_GetUnicode ||
    !mod.FPDFText_GetTextObject ||
    !mod.FPDFTextObj_GetFont ||
    !mod.FPDFText_GetFontSize
  ) {
    return out;
  }
  const tp = mod.FPDFText_LoadPage(pagePtr);
  if (!tp) return out;
  // FPDFText_GetFontSize returns the raw Tf operand, but many producers set Tf
  // 1 and carry the real size in the text matrix.
  const axisByObj = new Map<number, Axis>();
  try {
    const count = mod.FPDFText_CountChars(tp);
    for (let i = 0; i < count; i++) {
      const u = mod.FPDFText_GetUnicode(tp, i);
      if (!u) continue;
      const obj = mod.FPDFText_GetTextObject(tp, i);
      if (!obj) continue;
      let font = 0;
      try {
        font = mod.FPDFTextObj_GetFont(obj);
      } catch {
        /* skip */
      }
      if (!font) continue;
      let fm = out.get(font);
      if (!fm) {
        fm = new Map<number, number>();
        out.set(font, fm);
      }
      if (fm.has(u)) continue;
      // A ligature ("ffi") reads back as several chars at ONE origin, each with
      // the whole glyph's box: that is not the advance of a lone "f".
      const here = charOriginPt(m, tp, i);
      const sameGlyph = (j: number): boolean => {
        if (j < 0 || j >= count || !here || mod.FPDFText_GetTextObject!(tp, j) !== obj)
          return false;
        const other = charOriginPt(m, tp, j);
        return !!other && other.x === here.x && other.y === here.y;
      };
      if (sameGlyph(i - 1) || sameGlyph(i + 1)) continue;
      const fs = mod.FPDFText_GetFontSize(tp, i);
      if (!fs || fs <= 0) continue;
      let axis = axisByObj.get(obj);
      if (!axis) {
        axis = axisOf(m, tp, i);
        axisByObj.set(obj, axis);
      }
      const effFs = fs * axis.scale;
      if (!effFs || effFs <= 0) continue;
      // The loose char box is the glyph's own advance, which is what the emit
      // path wants: it re-applies the run's letter-spacing itself. On Type 3
      // faces (Figma/Skia exports) PDFium degrades it to the tight ink box,
      // which collapses every advance and stacks the glyphs on re-emit - so
      // an implausible value falls through to the pen movement on the page.
      // That gap includes any Tc the producer used, but an advance that is
      // slightly too wide beats one that is zero.
      let advEm: number | null = null;
      const adv = looseBoxAdvancePt(m, tp, i, axis);
      const looseEm = adv == null ? null : adv / effFs;
      if (
        looseEm != null &&
        looseEm >= MIN_PLAUSIBLE_ADVANCE_EM &&
        looseEm <= MAX_PLAUSIBLE_ADVANCE_EM
      ) {
        advEm = looseEm;
      } else if (adv != null) {
        // not near 45°, where it would bring the letter spacing of a watermark into other lines
        const next = i + 1 < count ? charOriginPt(m, tp, i + 1) : null;
        const [dx, dy] = here && next ? [next.x - here.x, next.y - here.y] : [0, 0];
        if (Math.abs(dy * axis.cos - dx * axis.sin) < 0.5) {
          const delta = (dx * axis.cos + dy * axis.sin) / effFs;
          if (delta >= MIN_PLAUSIBLE_ADVANCE_EM && delta <= MAX_PLAUSIBLE_ADVANCE_EM) {
            advEm = delta;
          }
        }
      }
      // No trustworthy measurement: leave the char unmapped so the caller
      // falls back to font metrics rather than advancing by ~nothing.
      if (advEm == null) continue;
      fm.set(u, advEm);
    }
  } finally {
    try {
      mod.FPDFText_ClosePage?.(tp);
    } catch {
      /* best-effort */
    }
  }
  return out;
}

/** On-page rendered advance (per em) of `ch` in `font`, or null if absent. */
export function onPageAdvanceEm(
  m: WrappedPdfiumModule,
  pagePtr: number,
  font: number,
  ch: string,
): number | null {
  if (!font) return null;
  let pageMap = onPageAdvCache.get(pagePtr);
  if (!pageMap) {
    pageMap = buildOnPageAdvMap(m, pagePtr);
    onPageAdvCache.set(pagePtr, pageMap);
  }
  const cp = ch.codePointAt(0) ?? 0;
  return pageMap.get(font)?.get(cp) ?? null;
}

/**
 * Build the page's advance map now, while every source glyph is still on the
 * page.
 *
 * The map is the only place a Type 3 glyph's real advance can come from, and
 * an edit removes the objects it is measured off. Warming it first is what
 * lets a re-emit keep the original face instead of collapsing.
 */
export function warmOnPageAdvances(m: WrappedPdfiumModule, pagePtr: number): void {
  if (!pagePtr || onPageAdvCache.has(pagePtr)) return;
  try {
    onPageAdvCache.set(pagePtr, buildOnPageAdvMap(m, pagePtr));
  } catch {
    /* best-effort - callers fall back to font metrics */
  }
}

/** Drop the per-page on-page-advance cache. */
export function resetOnPageAdvCache(): void {
  onPageAdvCache.clear();
}
