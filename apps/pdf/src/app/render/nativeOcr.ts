// SPDX-License-Identifier: Apache-2.0
// OCR's pages drawn by the desktop's native PDFium (docs/spec/native-compute.md, PDF
// rendering): a copy of the stored bytes opened there for one OCR run; editing and the
// editor's pages stay on the page's WASM PDFium. Loaded with OCR, never in the opening.
import {
  decodeFrame,
  invokeNative,
  nativeCaps,
  withNativeFallback,
} from '@gladoffice/platform/native-compute';
import type { PdfDocument } from '@/engine/pdfium/document';
import type { OcrRenderer } from '@/engine/ocr';
import { ocrPageScale } from '@/engine/ocr/raster';

interface Frame {
  width: number;
  height: number;
  format: 'rgba' | 'png';
}

/** The native copy's id; null where there is no native renderer or it refused the bytes. */
async function openCopy(bytes: Uint8Array, password?: string): Promise<number | null> {
  if (!(await nativeCaps())?.pdfRender) return null;
  try {
    const answer = await invokeNative(
      'native_pdf_open',
      bytes,
      password === undefined ? {} : { password },
    );
    return (JSON.parse(new TextDecoder().decode(answer)) as { id: number }).id;
  } catch (error) {
    console.warn('GladOffice: the native PDF renderer did not open the document', error);
    return null;
  }
}

/**
 * Draws `doc`'s pages from a native copy of `bytes` (which must be `doc` as it stands), as
 * `rasterizeForOcr` does (its scale, no annotations, no forms, PNG); `wasm` on any failure,
 * and `wasm` itself where there is no native renderer.
 */
export async function nativeOcrRenderer(
  bytes: Uint8Array,
  password: string | undefined,
  doc: PdfDocument,
  wasm: OcrRenderer,
): Promise<OcrRenderer> {
  const id = await openCopy(bytes, password);
  if (id === null) return wasm;
  const native = async (page: number, dpi: number, rotation: number) => {
    const meta = {
      id,
      page,
      scale: ocrPageScale(doc, page, dpi),
      rotation,
      annotations: false,
      forms: false,
      png: true,
    };
    const frame = decodeFrame(await invokeNative('native_pdf_render', new Uint8Array(0), meta));
    const head = frame.meta as Frame;
    if (head.format !== 'png') throw new Error('The native renderer answered another format.');
    return { png: frame.bytes.slice(), width: head.width, height: head.height };
  };
  return {
    render: (page, dpi, rotation) =>
      withNativeFallback(
        () => native(page, dpi, rotation),
        () => wasm.render(page, dpi, rotation),
        'PDF page rendering',
      ),
    dispose: () => {
      void invokeNative('native_pdf_close', new Uint8Array(0), { id }).catch(() => {});
      wasm.dispose();
    },
  };
}
