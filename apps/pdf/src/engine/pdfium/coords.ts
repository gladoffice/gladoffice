// SPDX-License-Identifier: Apache-2.0
/** Device (CSS pixel) ↔ page (PDF user space) conversions that honour /Rotate and CropBox. */
import type { PdfDocument } from './document';
import { readF64, withAlloc } from './memory';

export interface DevicePoint {
  x: number;
  y: number;
}

/**
 * Convert a point in the rendered page box (origin top-left, `scale` CSS px per
 * point of displayed size) to PDF user space.
 */
export function deviceToPage(
  doc: PdfDocument,
  pageIndex: number,
  x: number,
  y: number,
  scale: number,
): DevicePoint {
  const m = doc.m;
  const info = doc.pageInfo(pageIndex);
  const page = doc.page(pageIndex);
  const w = Math.max(1, Math.round(info.width * scale));
  const h = Math.max(1, Math.round(info.height * scale));
  return withAlloc(m, 16, (ptr) => {
    m.FPDF_DeviceToPage(page, 0, 0, w, h, 0, Math.round(x), Math.round(y), ptr, ptr + 8);
    return { x: readF64(m, ptr), y: readF64(m, ptr + 8) };
  });
}

export function pageToDevice(
  doc: PdfDocument,
  pageIndex: number,
  px: number,
  py: number,
  scale: number,
): DevicePoint {
  const m = doc.m;
  const info = doc.pageInfo(pageIndex);
  const page = doc.page(pageIndex);
  const w = Math.max(1, Math.round(info.width * scale));
  const h = Math.max(1, Math.round(info.height * scale));
  return withAlloc(m, 8, (ptr) => {
    m.FPDF_PageToDevice(page, 0, 0, w, h, 0, px, py, ptr, ptr + 4);
    const view = new DataView(
      (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
    );
    return { x: view.getInt32(ptr, true), y: view.getInt32(ptr + 4, true) };
  });
}

export interface DeviceRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A page-space rectangle (any corner order) as a device rectangle. */
export function rectToDevice(
  doc: PdfDocument,
  pageIndex: number,
  r: { left: number; bottom: number; right: number; top: number },
  scale: number,
): DeviceRect {
  const a = pageToDevice(doc, pageIndex, r.left, r.bottom, scale);
  const b = pageToDevice(doc, pageIndex, r.right, r.top, scale);
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** A device rectangle (two corners) as a normalised page-space rectangle. */
export function deviceRectToPage(
  doc: PdfDocument,
  pageIndex: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  scale: number,
) {
  const a = deviceToPage(doc, pageIndex, x0, y0, scale);
  const b = deviceToPage(doc, pageIndex, x1, y1, scale);
  return {
    left: Math.min(a.x, b.x),
    bottom: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    top: Math.max(a.y, b.y),
  };
}

/**
 * Matrix mapping "displayed page space" (origin bottom-left, points, y up) to
 * PDF user space, derived from PDFium's own device→page mapping so /Rotate
 * and the crop box are honoured.
 */
export function displayToPageMatrix(
  doc: PdfDocument,
  pageIndex: number,
): [number, number, number, number, number, number] {
  const info = doc.pageInfo(pageIndex);
  const H = info.height;
  const k = 1000;
  const p0 = deviceToPage(doc, pageIndex, 0, 0, 1);
  const p1 = deviceToPage(doc, pageIndex, k, 0, 1);
  const p2 = deviceToPage(doc, pageIndex, 0, k, 1);
  const a = (p1.x - p0.x) / k;
  const b = (p1.y - p0.y) / k;
  const c = (p2.x - p0.x) / k;
  const d = (p2.y - p0.y) / k;
  // device (dx, dy) = (x, H - y)  →  page = M · device
  return [a, b, -c, -d, p0.x + c * H, p0.y + d * H];
}
