// SPDX-License-Identifier: Apache-2.0
/** Renders pages to RGBA bitmaps for the on-screen preview and thumbnails. */
import { PdfError } from '../errors';
import type { PageInfo, PdfDocument, Rotation } from './document';

/** A display ratio above this buys no visible sharpness and doubles memory. */
const MAX_DPR = 3;
/** Budget for one page bitmap in pixels (32M ≈ 128MB RGBA). */
const MAX_RASTER_PIXELS = 32_000_000;

/** FPDF_RenderPageBitmap flags. */
export const FPDF_ANNOT = 0x01;
export const FPDF_LCD_TEXT = 0x02;
export const FPDF_NO_NATIVETEXT = 0x04;
export const FPDF_GRAYSCALE = 0x08;
export const FPDF_RENDER_LIMITEDIMAGECACHE = 0x200;
export const FPDF_RENDER_FORCEHALFTONE = 0x400;
export const FPDF_PRINTING = 0x800;
export const FPDF_REVERSE_BYTE_ORDER = 0x10;

export interface RenderOptions {
  /** Pixels per PDF point. */
  scale: number;
  /** Extra rotation applied on top of the page's own /Rotate. */
  rotation?: Rotation;
  /** Draw annotations (default true). */
  annotations?: boolean;
  /** Draw form fields through the form-fill environment (default true). */
  forms?: boolean;
  /** Background colour as 0xAARRGGBB (default opaque white). */
  background?: number;
  /** Render for printing (uses print appearance streams). */
  printing?: boolean;
}

export interface RenderedBitmap {
  width: number;
  height: number;
  /** RGBA, `width * height * 4` bytes. */
  data: Uint8ClampedArray<ArrayBuffer>;
}

export function rasterSize(
  info: Pick<PageInfo, 'width' | 'height'>,
  scale: number,
  rotation: Rotation = 0,
): { width: number; height: number } {
  const swap = rotation % 2 === 1;
  const w = swap ? info.height : info.width;
  const h = swap ? info.width : info.height;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/**
 * The scale to render at for a page displayed at `cssScale`: the device pixel
 * ratio multiplied in (capped) and then limited by the per-page pixel budget.
 */
export function deviceScale(
  info: Pick<PageInfo, 'width' | 'height'>,
  cssScale: number,
  dpr: number,
): number {
  const ratio = Math.min(Math.max(dpr || 1, 1), MAX_DPR);
  const cap = Math.sqrt(MAX_RASTER_PIXELS / Math.max(1, info.width * info.height));
  return Math.max(0.05, Math.min(cssScale * ratio, cap));
}

export function renderPage(doc: PdfDocument, index: number, opts: RenderOptions): RenderedBitmap {
  const m = doc.m;
  const info = doc.pageInfo(index);
  const rotation = opts.rotation ?? 0;
  const { width: w, height: h } = rasterSize(info, opts.scale, rotation);
  const page = doc.page(index);
  const annotations = opts.annotations ?? true;
  const forms = opts.forms ?? true;
  let flags = FPDF_REVERSE_BYTE_ORDER;
  if (annotations) flags |= FPDF_ANNOT;
  if (opts.printing) flags |= FPDF_PRINTING;

  // Format 1 = BGRA; with REVERSE_BYTE_ORDER the buffer comes out RGBA.
  const bitmap = m.FPDFBitmap_Create(w, h, 1);
  if (!bitmap) throw new PdfError('RENDER', `Cannot allocate a ${w}x${h} bitmap`);
  try {
    m.FPDFBitmap_FillRect(bitmap, 0, 0, w, h, opts.background ?? 0xffffffff);
    m.FPDF_RenderPageBitmap(bitmap, page, 0, 0, w, h, rotation, flags);
    if (forms && doc.form) {
      // Widgets without appearance streams are only drawn by the form layer.
      m.FPDF_FFLDraw(doc.form, bitmap, page, 0, 0, w, h, rotation, flags);
    }
    const buffer = m.FPDFBitmap_GetBuffer(bitmap);
    const stride = m.FPDFBitmap_GetStride(bitmap);
    const heap = new Uint8Array(
      (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
      buffer,
      stride * h,
    );
    const data = new Uint8ClampedArray(new ArrayBuffer(w * h * 4));
    if (stride === w * 4) {
      data.set(heap);
    } else {
      for (let y = 0; y < h; y++)
        data.set(heap.subarray(y * stride, y * stride + w * 4), y * w * 4);
    }
    return { width: w, height: h, data };
  } finally {
    m.FPDFBitmap_Destroy(bitmap);
  }
}

export function renderThumbnail(doc: PdfDocument, index: number, maxWidth: number): RenderedBitmap {
  const info = doc.pageInfo(index);
  const scale = maxWidth / Math.max(1, info.width);
  return renderPage(doc, index, { scale, forms: true });
}
