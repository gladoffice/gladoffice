// SPDX-License-Identifier: Apache-2.0
/**
 * Text recognition without the editor (docs/spec/pdf-agent.md, OCR without the app):
 * `@gladoffice/pdf/ocr`, apart from `./headless` so tesseract.js loads only when used.
 */
import {
  createOcrWorker,
  recognizeBestOrientation,
  type OcrAssets,
  type OcrRotation,
  type OcrWord,
} from '@gladoffice/ocr';
import { imagesToPdf, type ImageInput } from '../engine/convert/imagesToPdf';
import { rasterizeForOcr } from '../engine/ocr/raster';
import { PdfDocument } from '../engine/pdfium/document';

export { prepareOfficePdf } from '../engine/convert/officeOcr';

/** `w`'s box, read on a drawing turned `r` quarter turns clockwise, in the upright picture's pixels. */
function upright(
  w: OcrWord,
  r: OcrRotation,
  sx: number,
  sy: number,
  width: number,
  height: number,
) {
  const point = (u: number, v: number): [number, number] =>
    r === 0
      ? [u * sx, v * sy]
      : r === 1
        ? [v * sx, height - u * sy]
        : r === 2
          ? [width - u * sx, height - v * sy]
          : [width - v * sx, u * sy];
  const [ax, ay] = point(w.x0, w.y0);
  const [bx, by] = point(w.x1, w.y1);
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    ...w,
    x0: round(Math.min(ax, bx)),
    y0: round(Math.min(ay, by)),
    x1: round(Math.max(ax, bx)),
    y1: round(Math.max(ay, by)),
  };
}

/**
 * A picture's words: drawn by PDFium as a one-point-a-pixel page (so a JPEG needs no other
 * decoder) and read in its best orientation; boxes in the upright picture's pixels.
 */
export async function ocrPicture(
  image: ImageInput,
  langs: string[],
  assets: OcrAssets,
): Promise<{ words: OcrWord[]; rotation: OcrRotation; width: number; height: number }> {
  const doc = await PdfDocument.open(
    await imagesToPdf([{ ...image, dpi: 72 }], { pageSize: 'fit' }),
  );
  const made = createOcrWorker(langs, assets);
  try {
    const { width, height } = doc.pageInfo(0);
    const best = await recognizeBestOrientation(await made, (r) => rasterizeForOcr(doc, 0, 72, r));
    const side = best.rotation % 2 === 1;
    const sx = width / (side ? best.height : best.width);
    const sy = height / (side ? best.width : best.height);
    return {
      words: best.words.map((w) => upright(w, best.rotation, sx, sy, width, height)),
      rotation: best.rotation,
      width: Math.round(width),
      height: Math.round(height),
    };
  } finally {
    doc.dispose();
    await made.then((worker) => worker.terminate()).catch(() => {});
  }
}
