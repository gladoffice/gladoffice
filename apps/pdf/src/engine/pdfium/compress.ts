// SPDX-License-Identifier: Apache-2.0
/** Shrink a document: resample oversized images, drop metadata, rewrite. */
import type { PdfDocument } from './document';
import { get, resolveValue } from '../pdfdoc/compact';
import { matrix } from './page-images';
import { FPDF_PAGEOBJ_IMAGE, objectsOf } from './text';
import { readI32, withAlloc, free } from './memory';
import { clearMetadata } from './metadata';
import { inflate } from '../text/pdfdoc/bytes';
import { copyRgbaToBgraHeap } from '../text/pdfiumBitmapUtils';
import { yieldToMain } from '@gladoffice/platform/yield-to-main';

interface CompressOptions {
  signal?: AbortSignal;
  /** Images above this effective resolution are resampled down to it. */
  maxDpi: number;
  /** When given, resampled images are re-encoded as JPEG through this encoder (browser canvas). */
  jpegQuality?: number;
  removeMetadata?: boolean;
  /** Flatten annotation appearances into page content (form fields become static). */
  flattenAnnotations?: boolean;
  /** Called after each page with the pages done and the page count. */
  onProgress?: (done: number, total: number) => void;
}

export type JpegEncoder = (
  rgba: Uint8Array,
  width: number,
  height: number,
  quality: number,
) => Promise<Uint8Array | null>;

interface CompressReport {
  imagesResampled: number;
  imagesSeen: number;
}

const FORMAT_GRAY = 1;
const FORMAT_BGR = 2;
const FORMAT_BGRA = 4;

function readBitmapRgba(
  doc: PdfDocument,
  bitmap: number,
): { rgba: Uint8Array; width: number; height: number } | null {
  const m = doc.m;
  const width = m.FPDFBitmap_GetWidth(bitmap);
  const height = m.FPDFBitmap_GetHeight(bitmap);
  const stride = m.FPDFBitmap_GetStride(bitmap);
  const buffer = m.FPDFBitmap_GetBuffer(bitmap);
  const format = m.FPDFBitmap_GetFormat(bitmap);
  if (width <= 0 || height <= 0 || !buffer) return null;
  const heap = new Uint8Array(
    (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
  );
  const bpp = format === FORMAT_GRAY ? 1 : format === FORMAT_BGR ? 3 : 4;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    let src = buffer + y * stride;
    let dst = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (format === FORMAT_GRAY) {
        rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = heap[src]!;
        rgba[dst + 3] = 255;
      } else {
        rgba[dst] = heap[src + 2]!;
        rgba[dst + 1] = heap[src + 1]!;
        rgba[dst + 2] = heap[src]!;
        rgba[dst + 3] = format === FORMAT_BGRA ? heap[src + 3]! : 255;
      }
      src += bpp;
      dst += 4;
    }
  }
  return { rgba, width, height };
}

/** Box-filter downscale of RGBA pixels. */
export function downscaleRgba(
  src: Uint8Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Uint8Array {
  const out = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * sh) / dh);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * sw) / dw);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / dw));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * sw + xx) * 4;
          r += src[i]!;
          g += src[i + 1]!;
          b += src[i + 2]!;
          a += src[i + 3]!;
          n++;
        }
      }
      const o = (y * dw + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = a / n;
    }
  }
  return out;
}

function setImageFromRgba(
  doc: PdfDocument,
  page: number,
  obj: number,
  rgba: Uint8Array,
  width: number,
  height: number,
): boolean {
  const m = doc.m;
  const stride = width * 4;
  const buf = (m.pdfium.wasmExports as unknown as { malloc: (n: number) => number }).malloc(
    stride * height,
  );
  try {
    copyRgbaToBgraHeap(m, rgba, buf, width, height, stride);
    const bitmap = m.FPDFBitmap_CreateEx(width, height, FORMAT_BGRA, buf, stride);
    if (!bitmap) return false;
    try {
      return withAlloc(m, 4, (pagesPtr) => {
        // FPDFImageObj_SetBitmap wants the pages that show the object, to refresh caches.
        new DataView(
          (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
        ).setUint32(pagesPtr, page, true);
        return m.FPDFImageObj_SetBitmap(pagesPtr, 1, obj, bitmap);
      });
    } finally {
      m.FPDFBitmap_Destroy(bitmap);
    }
  } finally {
    free(m, buf);
  }
}

/** The sizes of the pictures with transparency, which PDFium's bitmap leaves out. */
async function maskedSizes(doc: PdfDocument): Promise<Set<string>> {
  const pdf = doc.readForCopy();
  const sizes = new Set<string>();
  for (const num of pdf.numbers) {
    const { value } = pdf.object(num);
    const mask = get(value, 'SMask') ?? get(value, 'Mask');
    if (!mask) continue;
    // PDFium gives every picture it makes from pixels a mask, also an opaque one. In a stencil,
    // or read the other way round, the same bytes hide the picture.
    const made = mask.kind === 'ref' ? pdf.object(mask.num) : null;
    if (made && !get(made.value, 'Decode') && !get(made.value, 'ImageMask')) {
      const alpha = await inflate(made.stream!);
      if (alpha?.every((byte) => byte === 255)) continue;
    }
    const [width, height] = ['Width', 'Height'].map((key) => resolveValue(pdf, get(value, key)));
    if (width?.kind === 'atom' && height?.kind === 'atom') sizes.add(`${width.raw}x${height.raw}`);
  }
  return sizes;
}

const imagesOf = (doc: PdfDocument, page: number) =>
  objectsOf(doc, page).filter(
    (obj) => obj && doc.m.FPDFPageObj_GetType(obj) === FPDF_PAGEOBJ_IMAGE,
  );

function readPicture(doc: PdfDocument, page: number, obj: number) {
  const { m } = doc;
  const [width, height, bitsPerPixel] = withAlloc(m, 28, (ptr) =>
    m.FPDFImageObj_GetImageMetadata(obj, page, ptr)
      ? [readI32(m, ptr), readI32(m, ptr + 4), readI32(m, ptr + 16)]
      : [0, 0, 0],
  );
  const [a, b, c, d] = matrix(doc, obj);
  const dpi = Math.max(
    (72 * width) / Math.max(1, Math.hypot(a, b)),
    (72 * height) / Math.max(1, Math.hypot(c, d)),
  );
  const stored = m.FPDFImageObj_GetImageDataRaw(obj, 0, 0);
  // the same in every place that draws the picture
  return { id: `${width}x${height}:${stored}`, width, height, bitsPerPixel, dpi, stored };
}

export async function compressDocument(
  doc: PdfDocument,
  opts: CompressOptions,
  encodeJpeg?: JpegEncoder,
): Promise<CompressReport> {
  if (!Number.isFinite(opts.maxDpi) || opts.maxDpi < 36 || opts.maxDpi > 2400)
    throw new Error('Invalid compression resolution');
  const m = doc.m;
  const report: CompressReport = { imagesResampled: 0, imagesSeen: 0 };
  // PDFium changes a shared picture for every place at once: the largest place decides.
  const lowestDpi = new Map<string, number>();
  for (let p = 0; p < doc.pageCount; p++) {
    opts.signal?.throwIfAborted();
    const page = doc.page(p);
    for (const obj of imagesOf(doc, page)) {
      const { id, dpi } = readPicture(doc, page, obj);
      lowestDpi.set(id, Math.min(dpi, lowestDpi.get(id) ?? dpi));
    }
    await yieldToMain();
  }
  const masked = await maskedSizes(doc);
  const made = new Set<string>();
  for (let p = 0; p < doc.pageCount; p++) {
    opts.signal?.throwIfAborted();
    const page = doc.page(p);
    let changed = false;
    for (const obj of imagesOf(doc, page)) {
      opts.signal?.throwIfAborted();
      report.imagesSeen++;
      const { id, width: pw, height: ph, stored, bitsPerPixel } = readPicture(doc, page, obj);
      // The page still names the picture as it was; PDFium writes again only what was touched.
      if (made.has(id)) {
        m.FPDFPageObj_Transform(obj, 1, 0, 0, 1, 0, 0);
        changed = true;
        continue;
      }
      // one bit is a scan that JPEG makes larger, or a stencil that takes the colour of the page
      if (pw <= 0 || ph <= 0 || bitsPerPixel === 1 || masked.has(`${pw}x${ph}`)) continue;
      const dpi = lowestDpi.get(id) ?? 0;
      if (dpi <= opts.maxDpi * 1.05) continue;
      const scale = opts.maxDpi / dpi;
      const dw = Math.max(1, Math.round(pw * scale));
      const dh = Math.max(1, Math.round(ph * scale));
      const bitmap = m.FPDFImageObj_GetBitmap(obj);
      if (!bitmap) continue;
      let pixels: { rgba: Uint8Array; width: number; height: number } | null;
      try {
        pixels = readBitmapRgba(doc, bitmap);
      } finally {
        m.FPDFBitmap_Destroy(bitmap);
      }
      if (!pixels) continue;
      const small = downscaleRgba(pixels.rgba, pixels.width, pixels.height, dw, dh);
      let ok = false;
      if (encodeJpeg && opts.jpegQuality !== undefined) {
        const jpeg = await encodeJpeg(small, dw, dh, opts.jpegQuality);
        if (jpeg && jpeg.length >= stored) continue;
        if (jpeg) {
          const ptr = (m.pdfium.wasmExports as unknown as { malloc: (n: number) => number }).malloc(
            jpeg.length,
          );
          new Uint8Array(
            (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory.buffer,
          ).set(jpeg, ptr);
          ok = m.EPDFImageObj_SetJpeg(page, 0, obj, ptr, jpeg.length);
          free(m, ptr);
        }
      }
      if (!ok) ok = setImageFromRgba(doc, page, obj, small, dw, dh);
      if (ok) {
        report.imagesResampled++;
        changed = true;
        made.add(readPicture(doc, page, obj).id);
      }
    }
    if (changed) m.FPDFPage_GenerateContent(page);
    if (opts.flattenAnnotations) m.FPDFPage_Flatten(page, 0);
    opts.onProgress?.(p + 1, doc.pageCount);
    await yieldToMain();
  }
  if (opts.removeMetadata) clearMetadata(doc);
  return report;
}
