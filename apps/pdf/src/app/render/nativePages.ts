// SPDX-License-Identifier: Apache-2.0
// Pages drawn by the desktop app's native PDFium (docs/spec/native-compute.md, PDF
// rendering): a copy of the stored document's bytes, opened there; editing stays here.
import { decodeFrame, invokeNative, nativeCaps } from '@gladoffice/platform/native-compute';
import type { Rotation } from '@/engine/pdfium/document';
import type { RenderedBitmap } from '@/engine/pdfium/render';

export interface NativeCopy {
  id: number;
  pageCount: number;
}

/** The native copy of `bytes`; null where there is no native renderer or it refused them. */
export async function openNativeCopy(
  bytes: Uint8Array,
  password?: string,
): Promise<NativeCopy | null> {
  if (!(await nativeCaps())?.pdfRender) return null;
  try {
    const answer = await invokeNative(
      'native_pdf_open',
      bytes,
      password === undefined ? {} : { password },
    );
    const { id, pageCount } = JSON.parse(new TextDecoder().decode(answer)) as NativeCopy;
    return { id, pageCount };
  } catch (error) {
    console.warn('GladOffice: the native PDF renderer did not open the document', error);
    return null;
  }
}

export function closeNativeCopy(copy: NativeCopy): void {
  void invokeNative('native_pdf_close', new Uint8Array(0), { id: copy.id }).catch(() => {});
}

interface Frame {
  width: number;
  height: number;
  format: 'rgba' | 'png';
}

interface NativeRender {
  scale: number;
  rotation?: Rotation;
  annotations?: boolean;
  forms?: boolean;
  png?: boolean;
}

async function render(copy: NativeCopy, page: number, opts: NativeRender) {
  const frame = decodeFrame(
    await invokeNative('native_pdf_render', new Uint8Array(0), { id: copy.id, page, ...opts }),
  );
  const head = frame.meta as Frame;
  if (head.format !== (opts.png ? 'png' : 'rgba'))
    throw new Error('The native renderer answered another format.');
  return { ...head, bytes: frame.bytes };
}

/** As render.ts's `renderPage` with its defaults (annotations and forms drawn). */
export async function renderNativePage(
  copy: NativeCopy,
  page: number,
  scale: number,
): Promise<RenderedBitmap> {
  const { width, height, bytes } = await render(copy, page, { scale });
  if (bytes.byteLength !== width * height * 4)
    throw new Error('The native page has the wrong size.');
  // its own buffer: the frame's view starts after the metadata
  return { width, height, data: new Uint8ClampedArray(bytes) };
}

/** A page for OCR, as `rasterizeForOcr` draws it (no annotations, no forms), as PNG. */
export async function renderNativeOcrPage(
  copy: NativeCopy,
  page: number,
  scale: number,
  rotation: Rotation,
): Promise<{ png: Uint8Array; width: number; height: number }> {
  const { width, height, bytes } = await render(copy, page, {
    scale,
    rotation,
    annotations: false,
    forms: false,
    png: true,
  });
  return { png: bytes.slice(), width, height };
}
