// SPDX-License-Identifier: Apache-2.0
/** Pull the images out of a document: JPEGs as they are, everything else as PNG. */
import type { PdfDocument } from '../pdfium/document';
import { readBytes, readF32, readI32, readU32, readUtf8, withAlloc } from '../pdfium/memory';
import { FPDF_PAGEOBJ_IMAGE } from '../pdfium/text';
import { encodeRgbaAsPng } from '../text/util/externalImageEdit';

interface ExtractedImage {
  pageIndex: number;
  /** Object index on the page. */
  objectIndex: number;
  name: string;
  bytes: Uint8Array;
  width: number;
  height: number;
  kind: 'jpeg' | 'png';
}

/** FPDF_COLORSPACE_* */
const CS_DEVICEGRAY = 1;
const CS_DEVICERGB = 2;
const CS_CALGRAY = 4;
const CS_CALRGB = 5;
const CS_ICCBASED = 7;

const FORMAT_GRAY = 1;
const FORMAT_BGR = 2;
const FORMAT_BGRX = 3;
const FORMAT_BGRA = 4;

function bitmapToRgba(
  m: PdfDocument['m'],
  bitmap: number,
): { rgba: Uint8Array; width: number; height: number } | null {
  const width = m.FPDFBitmap_GetWidth(bitmap);
  const height = m.FPDFBitmap_GetHeight(bitmap);
  const stride = m.FPDFBitmap_GetStride(bitmap);
  const format = m.FPDFBitmap_GetFormat(bitmap);
  const buf = m.FPDFBitmap_GetBuffer(bitmap);
  if (!width || !height || !buf) return null;
  const src = readBytes(m, buf, stride * height);
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      if (format === FORMAT_GRAY) {
        const g = src[row + x]!;
        rgba[o] = g;
        rgba[o + 1] = g;
        rgba[o + 2] = g;
        rgba[o + 3] = 255;
      } else if (format === FORMAT_BGR) {
        const p = row + x * 3;
        rgba[o] = src[p + 2]!;
        rgba[o + 1] = src[p + 1]!;
        rgba[o + 2] = src[p]!;
        rgba[o + 3] = 255;
      } else {
        const p = row + x * 4;
        rgba[o] = src[p + 2]!;
        rgba[o + 1] = src[p + 1]!;
        rgba[o + 2] = src[p]!;
        rgba[o + 3] = format === FORMAT_BGRA ? src[p + 3]! : 255;
      }
    }
  }
  void FORMAT_BGRX;
  return { rgba, width, height };
}

export interface ExtractImagesOptions {
  /** Skip images smaller than 64 px on both sides (icons, decorations). */
  skipSmall?: boolean;
  /** Keep only the first of images with identical content. */
  dedupe?: boolean;
  /** 'original' keeps JPEGs as they are; 'png' converts every image to PNG. */
  format?: 'original' | 'png';
  /** Only these object indices (on every page in `pages`). */
  objects?: number[];
  /** Stop once there are more than this many, so a caller that refuses that many decodes no more. */
  max?: number;
}

/** Images narrower and shorter than this (in pixels) count as tiny. */
const TINY_IMAGE = 64;

/** An image object's place on its page, in page space. */
export interface ImagePlacement {
  objectIndex: number;
  bounds: { left: number; bottom: number; right: number; top: number };
}

/** The image objects on a page, in paint order, with their bounds (for hit-testing). */
export function imagePlacements(doc: PdfDocument, pageIndex: number): ImagePlacement[] {
  const m = doc.m;
  const page = doc.page(pageIndex);
  const out: ImagePlacement[] = [];
  const count = m.FPDFPage_CountObjects(page);
  for (let j = 0; j < count; j++) {
    const obj = m.FPDFPage_GetObject(page, j);
    if (!obj || m.FPDFPageObj_GetType(obj) !== FPDF_PAGEOBJ_IMAGE) continue;
    const bounds = withAlloc(m, 16, (p) => {
      m.FPDFPageObj_GetBounds(obj, p, p + 4, p + 8, p + 12);
      return {
        left: readF32(m, p),
        bottom: readF32(m, p + 4),
        right: readF32(m, p + 8),
        top: readF32(m, p + 12),
      };
    });
    out.push({ objectIndex: j, bounds });
  }
  return out;
}

async function contentKey(kind: string, bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return `${kind}:${Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Extract every image object on `pages` (all pages by default). */
export async function extractImages(
  doc: PdfDocument,
  pages?: number[],
  onProgress?: (done: number, total: number) => void,
  options: ExtractImagesOptions = {},
): Promise<ExtractedImage[]> {
  const m = doc.m;
  const out: ExtractedImage[] = [];
  const seen = new Set<string>();
  const list = pages ?? Array.from({ length: doc.pageCount }, (_, i) => i);
  // false when the image is a duplicate; the key covers the decoded pixels or JPEG bytes
  const fresh = async (kind: string, bytes: Uint8Array) => {
    if (!options.dedupe) return true;
    const key = await contentKey(kind, bytes);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  for (let k = 0; k < list.length; k++) {
    const pageIndex = list[k]!;
    const page = doc.page(pageIndex);
    const count = m.FPDFPage_CountObjects(page);
    let n = 0;
    for (let j = 0; j < count; j++) {
      const obj = m.FPDFPage_GetObject(page, j);
      if (!obj || m.FPDFPageObj_GetType(obj) !== FPDF_PAGEOBJ_IMAGE) continue;
      if (options.max !== undefined && out.length > options.max) return out;
      const meta = withAlloc(m, 28, (p) => {
        if (!m.FPDFImageObj_GetImageMetadata(obj, page, p)) return null;
        return {
          width: readU32(m, p),
          height: readU32(m, p + 4),
          bpp: readU32(m, p + 16),
          colorspace: readI32(m, p + 20),
        };
      });
      if (!meta || !meta.width || !meta.height) continue;
      n++;
      if (options.objects && !options.objects.includes(j)) continue;
      if (options.skipSmall && meta.width < TINY_IMAGE && meta.height < TINY_IMAGE) continue;
      const filters = Array.from({ length: m.FPDFImageObj_GetImageFilterCount(obj) }, (_, f) =>
        readUtf8(m, (b, l) => m.FPDFImageObj_GetImageFilter(obj, f, b, l)),
      );
      const jpegOk =
        options.format !== 'png' &&
        ((filters.length === 1 &&
          filters[0] === 'DCTDecode' &&
          [CS_DEVICEGRAY, CS_DEVICERGB, CS_CALGRAY, CS_CALRGB].includes(meta.colorspace)) ||
          (filters.length === 1 &&
            filters[0] === 'DCTDecode' &&
            meta.colorspace === CS_ICCBASED &&
            meta.bpp <= 24));
      if (jpegOk) {
        const len = m.FPDFImageObj_GetImageDataRaw(obj, 0, 0);
        if (len > 0) {
          const bytes = withAlloc(m, len, (p) => {
            m.FPDFImageObj_GetImageDataRaw(obj, p, len);
            return readBytes(m, p, len);
          });
          if (bytes[0] === 0xff && bytes[1] === 0xd8) {
            if (!(await fresh('jpeg', bytes))) continue;
            out.push({
              pageIndex,
              objectIndex: j,
              name: `page${pageIndex + 1}-image${n}.jpg`,
              bytes,
              width: meta.width,
              height: meta.height,
              kind: 'jpeg',
            });
            continue;
          }
        }
      }
      let bitmap = m.FPDFImageObj_GetBitmap(obj);
      if (!bitmap) bitmap = m.FPDFImageObj_GetRenderedBitmap(doc.handle, page, obj);
      if (!bitmap) continue;
      try {
        const px = bitmapToRgba(m, bitmap);
        if (!px) continue;
        if (!(await fresh(`rgba${px.width}x${px.height}`, px.rgba))) continue;
        const png = await encodeRgbaAsPng(px);
        out.push({
          pageIndex,
          objectIndex: j,
          name: `page${pageIndex + 1}-image${n}.png`,
          bytes: png,
          width: px.width,
          height: px.height,
          kind: 'png',
        });
      } finally {
        m.FPDFBitmap_Destroy(bitmap);
      }
    }
    onProgress?.(k + 1, list.length);
  }
  return out;
}
