// SPDX-License-Identifier: Apache-2.0
/** Convert tab actions: PDF to images, text and Office files, image extraction, OCR. */
import { isPlatformCancellation } from '@gladoffice/platform/errors';
import { pictureName } from '@gladoffice/platform/export-settings';
import { untilAborted } from '@gladoffice/platform/worker-task';
import { showToast } from '@gladoffice/ui/toast-bus';
import { zipSync } from 'fflate';
import {
  documentText,
  extractImages,
  renderPages,
  encodeRgbaAsPng,
  type ExtractImagesOptions,
} from '@/engine/convert';
import { droppedAnnotations } from '@/engine/convert/losses';
import { getPlatform, type Platform } from '@/platform';
import { onPages } from '@/app/document/edits';
import { openDocumentWorker } from '@/app/render/pageMirror';
import { encodeJpegInBrowser } from '@/engine/text/util/jpegEncoder';
import { captureCopySource } from '@/app/document/exportActions';
import {
  DocumentOpCancelled,
  readDocument,
  runDocumentOp,
  type DocumentOpGuard,
} from '@/app/document/runDocumentOp';
import { errorMessage } from '@/app/error-message';
import { uiStore } from '@/app/stores/uiStore';
import { lang, t } from '@/app/i18n.svelte';
import type { OfficeConversionOptions, OfficeTarget } from '@/engine/convert/office';
import type { OcrResult } from '@/engine/ocr';

const ZIP_FILTER = { name: 'ZIP', extensions: ['zip'] };

/**
 * Where an export goes: the host's Save As, or a caller that takes the file instead
 * (the workspace control's export, docs/spec/agent-rpc.md).
 */
export type Deliver = Platform['saveAs'];
/** Each page done of a long export; it keeps the workspace control's call alive. */
type ExportProgress = (done: number, total: number) => void;
const saveAs: Deliver = (name, bytes, filters) => getPlatform().saveAs(name, bytes, filters);
const TEXT_FILTER = { name: 'Text', extensions: ['txt'] };

/**
 * An image save or copy that did not happen for a reason other than the user closing
 * the picker: an error toast, never silence (docs/spec/editors/pdf.md, Select picks images too).
 */
function saveFailed(error?: unknown): false {
  const message = error === undefined ? t('dialogs.error.unexpected') : errorMessage(error);
  showToast(message, 'error');
  return false;
}

/** true when written; a closed picker is quiet, any other failure says so. */
function saved(result: Awaited<ReturnType<Platform['saveAs']>>): boolean {
  return result.ok || result.cancelled ? result.ok : saveFailed();
}

function saveImageFile(img: { name: string; bytes: Uint8Array; kind: 'jpeg' | 'png' }) {
  const ext = img.kind === 'jpeg' ? 'jpg' : 'png';
  return getPlatform()
    .saveAs(img.name, img.bytes, [{ name: ext.toUpperCase(), extensions: [ext] }])
    .then(saved);
}

async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  const ui = uiStore.getState();
  // never under another operation's overlay, which this one's end would clear
  if (ui.busy) return null;
  ui.setBusy(label);
  try {
    return await fn();
  } catch (e) {
    if (isPlatformCancellation(e)) return null;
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

/** The OCR dialog's closing toast: pages that could not be read are named, not hidden. */
export function ocrDoneToast(result: OcrResult): { text: string; kind: 'success' | 'info' } {
  const done = t('dialogs.ocr.done', {
    pages: result.pagesProcessed,
    skipped: result.pagesSkipped,
    words: result.words,
  });
  if (!result.pagesFailed) return { text: done, kind: 'success' };
  return {
    text: `${done} ${t('dialogs.ocr.unread', { pages: result.pagesFailed })}`,
    kind: 'info',
  };
}

/** 1, 2, 3, 5 as "1-3, 5" */
function pageList(pages: number[]): string {
  const runs: number[][] = [];
  for (const page of pages) {
    const run = runs.at(-1);
    if (run?.at(-1) === page - 1) run[1] = page;
    else runs.push([page]);
  }
  return runs.map((run) => run.join('-')).join(', ');
}

export const convertActions = {
  /** Rebuild the document as an editable Word, PowerPoint or Excel file, in the browser. */
  async toOffice(
    target: OfficeTarget,
    dest: { deliver?: Deliver; onProgress?: ExportProgress } = {},
  ): Promise<boolean> {
    const source = await captureCopySource();
    if (!source) return false;
    // An unencrypted copy: the converter never needs the document password.
    const read = await readDocument('toOffice', (doc) => ({
      bytes: doc.saveWithoutSecurity(),
      dropped: Object.values(droppedAnnotations(doc)).reduce((sum, count) => sum + count, 0),
    }));
    if (!read || !source.isCurrent()) return false;
    const { bytes, dropped } = read;
    const result = await withCancellableBusy('toOffice', async (options) => {
      // Loaded on first use: the converter and its worker, and the OCR language map, stay out
      // of the editor's first download.
      // (each taken from its import: check:dead-code does not see a name taken from untilAborted)
      const [pdfToOffice, { ocrLanguagesFor }] = await untilAborted(
        Promise.all([
          import('@/engine/convert/office').then((m) => m.pdfToOffice),
          import('@gladoffice/i18n/ocr-languages'),
        ]),
        options.signal,
      );
      return pdfToOffice(bytes, target, {
        ...options,
        onProgress: (page, total) => {
          options.onProgress?.(page, total);
          dest.onProgress?.(page, total);
        },
        ocrLangs: ocrLanguagesFor(lang()),
      });
    });
    if (!result || !source.isCurrent()) return false;
    const pages = pageList(result.asPictures);
    const notes = [
      // an Excel file holds no page images
      result.scanned && target !== 'xlsx' && t('convert.scannedNotice'),
      pages && t(target === 'xlsx' ? 'convert.pagesLeftOut' : 'convert.pagesAsImages', { pages }),
      dropped && t('convert.commentsLeftOut', { count: dropped }),
    ].filter(Boolean);
    if (notes.length) showToast(notes.join('\n'), 'info');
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
    /** every page in one zip `<name>-<zipSuffix>.zip`, even one page (conversions.md 10.7) */
    zipSuffix?: string;
    batchPng?: boolean;
    /** JPEG or nothing: no PNG when the browser cannot encode JPEG */
    requireJpeg?: boolean;
  }): Promise<boolean> {
    const source = await captureCopySource();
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
          if (!bytes && opts.requireJpeg)
            throw new Error('This browser cannot encode JPEG pictures.');
          const ext = bytes ? 'jpg' : 'png';
          if (!bytes) bytes = await encodeRgbaAsPng({ rgba, width: p.width, height: p.height });
          const name =
            opts.batchPng && opts.pages.length > 1
              ? pictureName(source.name, ext, p.pageIndex, opts.pages.length)
              : `${source.name}-${p.pageIndex + 1}.${ext}`;
          out[name] = bytes;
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
    if (names.length === 1 && !opts.zipSuffix) {
      const name = names[0]!;
      const ext = name.split('.').pop()!;
      return (await deliver(name, files[name]!, [{ name: ext.toUpperCase(), extensions: [ext] }]))
        .ok;
    }
    const zip = zipSync(files, { level: 0 });
    return (await deliver(`${source.name}-${opts.zipSuffix ?? 'images'}.zip`, zip, [ZIP_FILTER]))
      .ok;
  },

  async text(pages?: number[]): Promise<string | null> {
    const source = await captureCopySource();
    if (!source) return null;
    const text = await readDocument('text', (doc) => documentText(doc, pages));
    return source.isCurrent() ? text : null;
  },

  async toText(pages?: number[], deliver: Deliver = saveAs): Promise<boolean> {
    const source = await captureCopySource();
    if (!source) return false;
    const text = await readDocument('text', (doc) => documentText(doc, pages));
    if (text === null || !source.isCurrent()) return false;
    return (await deliver(`${source.name}.txt`, new TextEncoder().encode(text), [TEXT_FILTER])).ok;
  },

  async extractImages(pages?: number[], options?: ExtractImagesOptions): Promise<boolean> {
    try {
      const source = await captureCopySource();
      if (!source) return saveFailed();
      const images = await readDocument('extractImages', (doc) =>
        extractImages(
          doc,
          pages,
          (done, total) => uiStore.getState().setBusyDetail(`${done} / ${total}`),
          options,
        ),
      );
      if (!images || !source.isCurrent()) return saveFailed();
      if (!images.length) {
        showToast(t('convert.noImages'), 'info');
        return false;
      }
      if (images.length === 1) return await saveImageFile(images[0]!);
      const files: Record<string, Uint8Array> = {};
      for (const img of images) files[img.name] = img.bytes;
      const zip = zipSync(files, { level: 0 });
      return saved(await getPlatform().saveAs(`${source.name}-images.zip`, zip, [ZIP_FILTER]));
    } catch (error) {
      return saveFailed(error);
    }
  },

  /** Save one image object (Select tool › Save image as…), in its own format. */
  async saveImage(pageIndex: number, objectIndex: number): Promise<boolean> {
    try {
      const source = await captureCopySource();
      if (!source) return saveFailed();
      const [img] =
        (await readDocument('extractImages', (doc) =>
          extractImages(doc, [pageIndex], undefined, { objects: [objectIndex] }),
        )) ?? [];
      if (!img || !source.isCurrent()) return saveFailed();
      return await saveImageFile(img);
    } catch (error) {
      return saveFailed(error);
    }
  },

  /** Copy one image object to the clipboard as PNG (Select tool › Copy image, Ctrl/⌘+C). */
  async copyImage(pageIndex: number, objectIndex: number): Promise<boolean> {
    // The clipboard takes a promise, so the write starts inside the user's gesture.
    const png = readDocument('extractImages', (doc) =>
      extractImages(doc, [pageIndex], undefined, { objects: [objectIndex], format: 'png' }),
    ).then((images) => {
      const img = images?.[0];
      if (!img) throw new Error('no image');
      return new Blob([img.bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' });
    });
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      showToast(t('view.imageCopied'), 'success');
      return true;
    } catch (error) {
      return saveFailed(error);
    }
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
  }): Promise<OcrResult | null> {
    let result: OcrResult | null = null;
    let reported = -1;
    let nothing = false;
    const ok = await runDocumentOp(
      `ocr: ${onPages(opts.pages)}`,
      async (doc) => {
        // Cancel ends the download, and every Tesseract worker mid-page (native-compute.md,
        // Multi-core OCR)
        const cancel = new AbortController();
        uiStore.getState().setBusyCancel(() => cancel.abort(new DocumentOpCancelled()));
        // Loaded on first use, with tesseract.js.
        const [{ ocrPages, createOcrRenderer, workerOcrRenderer }, { browserOcrAssets }] =
          await untilAborted(
            Promise.all([
              import('@/engine/ocr').then(({ ocrPages, createOcrRenderer, workerOcrRenderer }) => ({
                ocrPages,
                createOcrRenderer,
                workerOcrRenderer,
              })),
              import('@gladoffice/ocr/browser-assets'),
            ]),
            cancel.signal,
          );
        // the warm PDFium worker renders: its copy of the open document when that is the
        // document as stored (OCR only adds invisible text, after each page is drawn)
        const shared = await openDocumentWorker();
        const renderer = shared?.slot
          ? workerOcrRenderer(shared.worker, shared.slot)
          : await createOcrRenderer(doc, shared?.worker);
        try {
          // ocrPages hears only a Cancel that comes after it starts
          cancel.signal.throwIfAborted();
          result = await ocrPages(doc, opts.pages, {
            renderer,
            signal: cancel.signal,
            keepWorker: true,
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
        } finally {
          uiStore.getState().setBusyCancel(null);
          renderer.dispose();
        }
        // every page already had text: no history entry for an unchanged document
        nothing = result.pagesProcessed === 0;
        if (nothing) throw new DocumentOpCancelled();
      },
      { ...opts.guard, writesPages: true },
    );
    return ok || nothing ? result : null;
  },
};
