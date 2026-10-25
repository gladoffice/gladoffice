// SPDX-License-Identifier: Apache-2.0
/** Convert tab actions: images ↔ PDF, text, image extraction, Office export, OCR. */
import { zipSync } from 'fflate';
import {
  documentText,
  extractImages,
  imagesToPdf,
  jpegSize,
  renderPages,
  encodeRgbaAsPng,
  type ImageInput,
} from '@/engine/convert';
import { decodeImageForEmbed } from '@/engine/text/util/imagePicking';
import { getPlatform, IMAGE_FILTER, type OpenedFile, type Platform } from '@/platform';
import { encodeJpegInBrowser } from '@/app/document/jpegEncoder';
import { captureCopySource } from '@/app/document/exportActions';
import {
  DocumentOpCancelled,
  readDocument,
  runDocumentOp,
  type DocumentOpGuard,
} from '@/app/document/runDocumentOp';
import { errorMessage } from '@/app/error-message';
import { uiStore } from '@/app/stores/uiStore';
import i18n, { t } from 'i18next';
import { officeOcrLanguages } from '@/engine/ocr/languages';
import type { OfficeConversionOptions, OfficeTarget } from '@/engine/convert/office';

const ZIP_FILTER = { name: 'ZIP', extensions: ['zip'] };

/**
 * Where an export goes: the host's Save As, or a caller that takes the file instead
 * (the workspace control's export, docs/spec/agent-rpc.md).
 */
export type Deliver = Platform['saveAs'];
/** Each page done of a long export; it keeps the workspace control's call alive. */
export type ExportProgress = (done: number, total: number) => void;
const saveAs: Deliver = (name, bytes, filters) => getPlatform().saveAs(name, bytes, filters);
const TEXT_FILTER = { name: 'Text', extensions: ['txt'] };

function mimeFor(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return ext === 'jpg' || ext === 'jpeg'
    ? 'image/jpeg'
    : ext === 'png'
      ? 'image/png'
      : ext === 'gif'
        ? 'image/gif'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'bmp'
            ? 'image/bmp'
            : 'application/octet-stream';
}

/** Decode a picked image file into an engine image (JPEGs pass through). */
export async function decodeImageInput(file: OpenedFile): Promise<ImageInput> {
  const size = jpegSize(file.bytes);
  const f = new File([file.bytes as BlobPart], file.name, { type: mimeFor(file.name) });
  const { decoded, jpegBytes } = await decodeImageForEmbed(f);
  return {
    name: file.name,
    width: decoded.width,
    height: decoded.height,
    rgba: decoded.rgba,
    jpeg: jpegBytes,
    dpi: size?.dpi,
  };
}

async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  const ui = uiStore.getState();
  // never under another operation's overlay, which this one's end would clear
  if (ui.busy) return null;
  ui.setBusy(label);
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    ui.showError(t('dialogs.error.title'), errorMessage(e));
    return null;
  } finally {
    uiStore.getState().setBusy(null);
  }
}

/** Busy overlay with a Cancel button and a page counter. */
async function withCancellableBusy<T>(
  label: string,
  fn: (options: OfficeConversionOptions) => Promise<T>,
): Promise<T | null> {
  return withBusy(label, async () => {
    const controller = new AbortController();
    uiStore.getState().setBusyCancel(() => {
      controller.abort();
      uiStore.getState().setBusyCancel(null);
    });
    return fn({
      signal: controller.signal,
      onProgress: (page, total) => {
        if (!controller.signal.aborted)
          uiStore.getState().setBusyDetail(t('convert.pageProgress', { page, total }));
      },
    });
  });
}

export const convertActions = {
  /** Pick images and build a PDF from them (returned as a file to open). */
  async fromImages(): Promise<OpenedFile | null> {
    const files = await getPlatform().openFiles({ multiple: true, filters: [IMAGE_FILTER] });
    if (!files.length) return null;
    return withBusy('fromImages', async () => {
      const images: ImageInput[] = [];
      for (const f of files) images.push(await decodeImageInput(f));
      const bytes = await imagesToPdf(images, { pageSize: 'fit' });
      const name = files.length === 1 ? files[0]!.name.replace(/\.[^.]+$/, '') : 'images';
      return { name: `${name}.pdf`, bytes };
    });
  },

  /** Rebuild the document as an editable Word, PowerPoint or Excel file, in the browser. */
  async toOffice(
    target: OfficeTarget,
    dest: { deliver?: Deliver; onProgress?: ExportProgress } = {},
  ): Promise<boolean> {
    const source = captureCopySource();
    if (!source) return false;
    // An unencrypted copy: the converter never needs the document password.
    const bytes = await readDocument('toOffice', (doc) => doc.saveWithoutSecurity());
    if (!bytes || !source.isCurrent()) return false;
    // Loaded on first use: the converter and its worker stay out of the editor's first download.
    const { pdfToOffice } = await import('@/engine/convert/office');
    if (!source.isCurrent()) return false;
    const result = await withCancellableBusy('toOffice', (options) =>
      pdfToOffice(bytes, target, {
        ...options,
        onProgress: (page, total) => {
          options.onProgress?.(page, total);
          dest.onProgress?.(page, total);
        },
        ocrLangs: officeOcrLanguages(i18n.language),
      }),
    );
    if (!result || !source.isCurrent()) return false;
    if (result.scanned) uiStore.getState().toast('info', t('convert.scannedNotice'));
    const label = target === 'docx' ? 'Word' : target === 'xlsx' ? 'Excel' : 'PowerPoint';
    return (
      await (dest.deliver ?? saveAs)(`${source.name}.${target}`, result.bytes, [
        { name: label, extensions: [target] },
      ])
    ).ok;
  },

  async toImages(opts: {
    format: 'png' | 'jpeg';
    dpi: number;
    pages: number[];
    quality?: number;
    deliver?: Deliver;
    onProgress?: ExportProgress;
  }): Promise<boolean> {
    const source = captureCopySource();
    if (!source) return false;
    const files = await readDocument('toImages', async (doc) => {
      const out: Record<string, Uint8Array> = {};
      const ui = uiStore.getState();
      await renderPages(
        doc,
        opts.pages,
        opts.dpi,
        async (p) => {
          const rgba = new Uint8Array(p.rgba.buffer, p.rgba.byteOffset, p.rgba.byteLength);
          let bytes: Uint8Array | null = null;
          if (opts.format === 'jpeg')
            bytes = await encodeJpegInBrowser(rgba, p.width, p.height, opts.quality ?? 90);
          const ext = bytes ? 'jpg' : 'png';
          if (!bytes) bytes = await encodeRgbaAsPng({ rgba, width: p.width, height: p.height });
          out[`${source.name}-${p.pageIndex + 1}.${ext}`] = bytes;
        },
        (done, total) => {
          ui.setBusyDetail(`${done} / ${total}`);
          opts.onProgress?.(done, total);
        },
      );
      return out;
    });
    if (!files || !source.isCurrent()) return false;
    const deliver = opts.deliver ?? saveAs;
    const names = Object.keys(files);
    if (names.length === 1) {
      const name = names[0]!;
      const ext = name.split('.').pop()!;
      return (await deliver(name, files[name]!, [{ name: ext.toUpperCase(), extensions: [ext] }]))
        .ok;
    }
    const zip = zipSync(files, { level: 0 });
    return (await deliver(`${source.name}-images.zip`, zip, [ZIP_FILTER])).ok;
  },

  async text(pages?: number[]): Promise<string | null> {
    const source = captureCopySource();
    if (!source) return null;
    const text = await readDocument('text', (doc) => documentText(doc, pages));
    return source.isCurrent() ? text : null;
  },

  async toText(pages?: number[], deliver: Deliver = saveAs): Promise<boolean> {
    const source = captureCopySource();
    if (!source) return false;
    const text = await readDocument('text', (doc) => documentText(doc, pages));
    if (text === null || !source.isCurrent()) return false;
    return (await deliver(`${source.name}.txt`, new TextEncoder().encode(text), [TEXT_FILTER])).ok;
  },

  async extractImages(pages?: number[]): Promise<boolean> {
    const source = captureCopySource();
    if (!source) return false;
    const images = await readDocument('extractImages', (doc) =>
      extractImages(doc, pages, (done, total) =>
        uiStore.getState().setBusyDetail(`${done} / ${total}`),
      ),
    );
    if (!images || !source.isCurrent()) return false;
    if (!images.length) {
      uiStore.getState().toast('info', t('convert.noImages'));
      return false;
    }
    if (images.length === 1) {
      const img = images[0]!;
      const ext = img.kind === 'jpeg' ? 'jpg' : 'png';
      return (
        await getPlatform().saveAs(img.name, img.bytes, [
          { name: ext.toUpperCase(), extensions: [ext] },
        ])
      ).ok;
    }
    const files: Record<string, Uint8Array> = {};
    for (const img of images) files[img.name] = img.bytes;
    const zip = zipSync(files, { level: 0 });
    return (await getPlatform().saveAs(`${source.name}-images.zip`, zip, [ZIP_FILTER])).ok;
  },

  /**
   * Recognize `pages` (zero-based) and add their invisible text layer, as one history
   * entry. The OCR dialog and the AI's pdf_ocr share it: `guard` is the AI run's,
   * checked before each page, and `onPage` reports the pages done of those to recognize.
   */
  async ocr(opts: {
    langs: string[];
    pages: number[];
    skipPagesWithText: boolean;
    dpi?: number;
    guard?: DocumentOpGuard;
    onPage?: (done: number, total: number) => void;
  }): Promise<{ pagesProcessed: number; pagesSkipped: number; words: number } | null> {
    let result: { pagesProcessed: number; pagesSkipped: number; words: number } | null = null;
    // Loaded on first use, with tesseract.js.
    const [{ ocrPages }, { browserOcrAssets }] = await Promise.all([
      import('@/engine/ocr'),
      import('@/engine/ocr/browserAssets'),
    ]);
    let reported = -1;
    let nothing = false;
    const ok = await runDocumentOp(
      'ocr',
      async (doc) => {
        result = await ocrPages(doc, opts.pages, {
          langs: opts.langs,
          dpi: opts.dpi ?? 300,
          skipPagesWithText: opts.skipPagesWithText,
          assets: browserOcrAssets(),
          ...(opts.guard?.assertCurrent ? { beforePage: opts.guard.assertCurrent } : {}),
          onProgress: (p) => {
            uiStore
              .getState()
              .setBusyDetail(
                `${p.status} · ${p.page + 1} (${p.done + 1}/${p.total}) ${Math.round(p.progress * 100)}%`,
              );
            // once per page, not per recognition percent
            if (p.done !== reported) opts.onPage?.((reported = p.done), p.total);
          },
        });
        // every page already had text: no history entry for an unchanged document
        nothing = result.pagesProcessed === 0;
        if (nothing) throw new DocumentOpCancelled();
      },
      opts.guard,
    );
    return ok || nothing ? result : null;
  },
};
