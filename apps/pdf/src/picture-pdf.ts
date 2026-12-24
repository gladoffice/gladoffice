// SPDX-License-Identifier: Apache-2.0
/**
 * One picture as a one-page PDF: the PDF editor's Images → PDF with its Add files decoding
 * (docs/spec/editors/pdf.md, PDF ribbon and adding pages; conversions.md 8 and 10.3).
 * `@gladoffice/pdf/picture-pdf` for Batch convert, which runs it in the shell page; its
 * types are in picture-pdf-api.d.ts, since the shell does not compile this app.
 */
import pdfiumWasmUrl from '@embedpdf/pdfium/pdfium.wasm?url';
import { imagesToPdf, jpegSize, type ImageInput } from './engine/convert/imagesToPdf';
import { pictureToImage } from './engine/convert/pictures';
import { configurePdfium, pdfiumSource } from './engine/pdfium/module';
import { decodeToRgba } from './engine/text/util/imagePicking';
import type * as api from './picture-pdf-api';

type PicturePdfOptions = api.PicturePdfOptions;

const MM = 72 / 25.4;

function mimeFor(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  return ['png', 'gif', 'webp', 'bmp'].includes(ext) ? `image/${ext}` : 'application/octet-stream';
}

/** Decode a picture file into an engine image (JPEGs pass through). */
async function decodeImageInput(file: { name: string; bytes: Uint8Array }): Promise<ImageInput> {
  const size = jpegSize(file.bytes);
  const blob = new File([file.bytes as BlobPart], file.name, { type: mimeFor(file.name) });
  const decoded = await decodeToRgba(blob);
  return {
    name: file.name,
    width: decoded.width,
    height: decoded.height,
    rgba: decoded.rgba,
    // imagesToPdf cuts its camera data and turns it on the page
    jpeg: blob.type === 'image/jpeg' ? file.bytes : undefined,
    dpi: size?.dpi,
  };
}

/**
 * The image editor's decoder (docs/spec/conversions.md, 8. PDF), loaded only for the
 * pictures the browser does not draw. The package exports no `decode`, so its codec
 * module is imported by path.
 */
async function loadPictureDecoder() {
  const { decode } = await import('../../../packages/image-editor/src/codec');
  return async (picture: Blob) => (await decode(picture)).pixels;
}

/** The PDF bytes of one picture; outside the editor PDFium loads from the build's own file. */
export async function pictureToPdf(
  file: { name: string; bytes: Uint8Array },
  options: PicturePdfOptions,
): Promise<Uint8Array> {
  const source = pdfiumSource();
  if (!source.wasmUrl && !source.wasmBinary)
    configurePdfium({ wasmUrl: new URL(pdfiumWasmUrl, document.baseURI).href });
  return imagesToPdf([await pictureToImage(file, decodeImageInput, loadPictureDecoder)], {
    pageSize: options.pageSize,
    margin: options.margin * MM,
  });
}

// the published types say what this module does
pictureToPdf satisfies typeof api.pictureToPdf;
