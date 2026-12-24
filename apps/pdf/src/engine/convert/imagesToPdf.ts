// SPDX-License-Identifier: Apache-2.0
/** Images → PDF: one page per image, JPEG passthrough when possible. */
import { PdfDocument } from '../pdfium/document';
import { A4, LETTER, createBlankDocument } from '../pdfium/create';
import { insertBlankPage } from '../pdfium/pages';
import { createImageObject, generateContent, insertObject } from '../pdfium/objects';
import { PdfError } from '../errors';
import { orientationMatrix, swapsSides } from './orientation';

export interface ImageInput {
  name?: string;
  /** The size as the picture is seen (a JPEG's own header and EXIF orientation win). */
  width: number;
  height: number;
  rgba?: Uint8Array | Uint8ClampedArray;
  jpeg?: Uint8Array;
  /** Pixels per inch when known (JFIF density, EXIF); 96 otherwise. */
  dpi?: number;
}

interface ImagesToPdfOptions {
  /** 'fit' sizes each page to its image; otherwise the image is scaled to fit inside the margins. */
  pageSize?: 'fit' | 'a4' | 'letter';
  /** Page margin in points for fixed page sizes (default 36). */
  margin?: number;
  /** Turn a fixed page landscape when the image is wider than tall. */
  autoOrient?: boolean;
}

/** Width/height (and JFIF density when present) from a JPEG's headers. */
export function jpegSize(
  bytes: Uint8Array,
): { width: number; height: number; dpi?: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  let dpi: number | undefined;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1]!;
    if (
      marker === 0xd8 ||
      (marker >= 0xd0 && marker <= 0xd7) ||
      marker === 0x01 ||
      marker === 0xff
    ) {
      i += marker === 0xff ? 1 : 2;
      continue;
    }
    const len = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    if (
      marker === 0xe0 &&
      len >= 16 &&
      bytes[i + 4] === 0x4a &&
      bytes[i + 5] === 0x46 &&
      bytes[i + 6] === 0x49 &&
      bytes[i + 7] === 0x46
    ) {
      const units = bytes[i + 11]!;
      const xd = (bytes[i + 12]! << 8) | bytes[i + 13]!;
      if (units === 1 && xd > 0) dpi = xd;
      else if (units === 2 && xd > 0) dpi = xd * 2.54;
    }
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && i + 9 <= bytes.length) {
      const height = (bytes[i + 5]! << 8) | bytes[i + 6]!;
      const width = (bytes[i + 7]! << 8) | bytes[i + 8]!;
      return { width, height, ...(dpi ? { dpi } : {}) };
    }
    if (marker === 0xda) break; // start of scan without SOF: give up
    i += 2 + len;
  }
  return null;
}

type SeenImage = ImageInput & { orientation: number };

/** The picture as it is seen: a JPEG turned by its EXIF orientation (1 when none). */
function upright(image: ImageInput, jpegOrientation: (jpeg: Uint8Array) => number): SeenImage {
  const size = image.jpeg && jpegSize(image.jpeg);
  if (!image.jpeg || !size) return { ...image, orientation: 1 };
  const orientation = jpegOrientation(image.jpeg);
  const [width, height] = swapsSides(orientation)
    ? [size.height, size.width]
    : [size.width, size.height];
  return { ...image, width, height, orientation };
}

function pageSizeFor(
  image: ImageInput,
  opts: ImagesToPdfOptions,
): { width: number; height: number } {
  if (!opts.pageSize || opts.pageSize === 'fit') {
    const dpi = image.dpi && image.dpi > 0 ? image.dpi : 96;
    const k = 72 / dpi;
    return { width: Math.max(1, image.width * k), height: Math.max(1, image.height * k) };
  }
  const base = opts.pageSize === 'letter' ? LETTER : A4;
  const landscape = (opts.autoOrient ?? true) && image.width > image.height;
  return landscape ? { width: base.height, height: base.width } : { ...base };
}

/** Build a PDF with one page per image. */
export async function imagesToPdf(
  images: ImageInput[],
  opts: ImagesToPdfOptions = {},
): Promise<Uint8Array> {
  if (!images.length) throw new PdfError('INVALID_ARGUMENT', 'No images');
  const { jpegOrientation, stripJpegMetadata } = await import('@gladoffice/ooxml-repair/jpeg');
  const seen = images.map((i) =>
    upright(i.jpeg ? { ...i, jpeg: stripJpegMetadata(i.jpeg) } : i, jpegOrientation),
  );
  const first = pageSizeFor(seen[0]!, opts);
  const doc = await PdfDocument.open(await createBlankDocument(1, first));
  try {
    seen.forEach((image, i) => {
      const size = i === 0 ? first : pageSizeFor(image, opts);
      if (i > 0) insertBlankPage(doc, i, size);
      let x = 0;
      let y = 0;
      let w = size.width;
      let h = size.height;
      if (opts.pageSize && opts.pageSize !== 'fit') {
        const margin = opts.margin ?? 36;
        const boxW = size.width - 2 * margin;
        const boxH = size.height - 2 * margin;
        const k = Math.min(boxW / image.width, boxH / image.height);
        w = image.width * k;
        h = image.height * k;
        x = (size.width - w) / 2;
        y = (size.height - h) / 2;
      }
      const obj =
        (image.orientation !== 1 && orientedJpeg(doc, i, image, x, y, w, h)) ||
        createImageObject(
          doc,
          i,
          {
            rgba: image.rgba,
            jpeg: image.orientation === 1 ? image.jpeg : undefined,
            width: image.width,
            height: image.height,
          },
          x,
          y,
          w,
          h,
        );
      insertObject(doc, i, obj);
      generateContent(doc, i);
    });
    return doc.save();
  } finally {
    doc.dispose();
  }
}

/**
 * A JPEG with an EXIF orientation, embedded as it is and drawn turned or mirrored into the
 * box; 0 when PDFium refuses the JPEG (its pixels, already upright, are used instead).
 */
function orientedJpeg(
  doc: PdfDocument,
  pageIndex: number,
  image: SeenImage,
  x: number,
  y: number,
  w: number,
  h: number,
): number {
  let obj: number;
  try {
    obj = createImageObject(doc, pageIndex, { jpeg: image.jpeg, width: 1, height: 1 }, 0, 0, 1, 1);
  } catch {
    return 0;
  }
  doc.m.FPDFPageObj_Transform(obj, ...orientationMatrix(image.orientation, x, y, w, h));
  return obj;
}
