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
import { getPlatform, IMAGE_FILTER, type OpenedFile } from '@/platform';
import { encodeJpegInBrowser } from '@/app/document/jpegEncoder';
import { readDocument, runDocumentOp } from '@/app/document/runDocumentOp';
import { errorMessage } from '@/app/error-message';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { t } from 'i18next';
import type { OfficeConversionOptions, OfficeTarget } from '@/engine/convert/office';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';

const ZIP_FILTER = { name: 'ZIP', extensions: ['zip'] };
const TEXT_FILTER = { name: 'Text', extensions: ['txt'] };

function baseName(): string {
  return (useDocumentStore.getState().file?.name ?? 'document').replace(/\.pdf$/i, '');
}

/** Bind derived output to its source and recheck live copy permission before delivery. */
function captureCopySource() {
  const state = useDocumentStore.getState();
  const doc = state.doc;
  if (!doc || doc.isDisposed || state.loading) return null;
  const isCurrent = () => {
    const current = useDocumentStore.getState();
    return (
      current.doc === doc &&
      current.sourceGeneration === state.sourceGeneration &&
      !current.loading &&
      !doc.isDisposed &&
      current.revision === state.revision &&
      current.pageRevisions === state.pageRevisions &&
      (isOwnerUnlocked(doc) || readPermissions(doc).copy)
    );
  };
  return isCurrent() ? { name: baseName(), isCurrent } : null;
}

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
  const ui = useUiStore.getState();
  ui.setBusy(label);
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    ui.showError(t('dialogs.error.title'), errorMessage(e));
    return null;
  } finally {
    useUiStore.getState().setBusy(null);
  }
}

/** Busy overlay with a Cancel button and a page counter. */
async function withCancellableBusy<T>(
  label: string,
  fn: (options: OfficeConversionOptions) => Promise<T>,
): Promise<T | null> {
  return withBusy(label, async () => {
    const controller = new AbortController();
    useUiStore.getState().setBusyCancel(() => {
      controller.abort();
      useUiStore.getState().setBusyCancel(null);
    });
    return fn({
      signal: controller.signal,
      onProgress: (page, total) => {
        if (!controller.signal.aborted)
          useUiStore.getState().setBusyDetail(t('convert.pageProgress', { page, total }));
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
  async toOffice(target: OfficeTarget): Promise<boolean> {
    const source = captureCopySource();
    if (!source) return false;
    // An unencrypted copy: the converter never needs the document password.
    const bytes = await readDocument('toOffice', (doc) => doc.saveWithoutSecurity());
    if (!bytes || !source.isCurrent()) return false;
    // Loaded on first use: the converter and its worker stay out of the editor's first download.
    const { pdfToOffice } = await import('@/engine/convert/office');
    if (!source.isCurrent()) return false;
    const out = await withCancellableBusy('toOffice', (options) =>
      pdfToOffice(bytes, target, options),
    );
    if (!out || !source.isCurrent()) return false;
    if (out.scanned) useUiStore.getState().toast('info', t('convert.scannedNotice'));
    const label = target === 'docx' ? 'Word' : target === 'xlsx' ? 'Excel' : 'PowerPoint';
    return (
      await getPlatform().saveAs(`${source.name}.${target}`, out.bytes, [
        { name: label, extensions: [target] },
      ])
    ).ok;
  },

  async toImages(opts: {
    format: 'png' | 'jpeg';
    dpi: number;
    pages: number[];
    quality?: number;
  }): Promise<boolean> {
    const source = captureCopySource();
    if (!source) return false;
    const files = await readDocument('toImages', async (doc) => {
      const out: Record<string, Uint8Array> = {};
      const ui = useUiStore.getState();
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
        (done, total) => ui.setBusyDetail(`${done} / ${total}`),
      );
      return out;
    });
    if (!files || !source.isCurrent()) return false;
    const names = Object.keys(files);
    if (names.length === 1) {
      const name = names[0]!;
      const ext = name.split('.').pop()!;
      return (
        await getPlatform().saveAs(name, files[name]!, [
          { name: ext.toUpperCase(), extensions: [ext] },
        ])
      ).ok;
    }
    const zip = zipSync(files, { level: 0 });
    return (await getPlatform().saveAs(`${source.name}-images.zip`, zip, [ZIP_FILTER])).ok;
  },

  async text(pages?: number[]): Promise<string | null> {
    const source = captureCopySource();
    if (!source) return null;
    const text = await readDocument('text', (doc) => documentText(doc, pages));
    return source.isCurrent() ? text : null;
  },

  async toText(pages?: number[]): Promise<boolean> {
    const source = captureCopySource();
    if (!source) return false;
    const text = await convertActions.text(pages);
    if (text === null || !source.isCurrent()) return false;
    return (
      await getPlatform().saveAs(`${source.name}.txt`, new TextEncoder().encode(text), [
        TEXT_FILTER,
      ])
    ).ok;
  },

  async extractImages(pages?: number[]): Promise<boolean> {
    const source = captureCopySource();
    if (!source) return false;
    const images = await readDocument('extractImages', (doc) =>
      extractImages(doc, pages, (done, total) =>
        useUiStore.getState().setBusyDetail(`${done} / ${total}`),
      ),
    );
    if (!images || !source.isCurrent()) return false;
    if (!images.length) {
      useUiStore.getState().toast('info', t('convert.noImages'));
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

  async ocr(opts: {
    langs: string[];
    pages: number[];
    skipPagesWithText: boolean;
    dpi?: number;
  }): Promise<{ pagesProcessed: number; pagesSkipped: number; words: number } | null> {
    let result: { pagesProcessed: number; pagesSkipped: number; words: number } | null = null;
    // Loaded on first use, with tesseract.js.
    const [{ ocrPages }, { browserOcrAssets }] = await Promise.all([
      import('@/engine/ocr'),
      import('@/engine/ocr/browserAssets'),
    ]);
    const ok = await runDocumentOp('ocr', async (doc) => {
      result = await ocrPages(doc, opts.pages, {
        langs: opts.langs,
        dpi: opts.dpi ?? 300,
        skipPagesWithText: opts.skipPagesWithText,
        assets: browserOcrAssets(),
        onProgress: (p) =>
          useUiStore
            .getState()
            .setBusyDetail(
              `${p.status} · ${p.page + 1} (${p.done + 1}/${p.total}) ${Math.round(p.progress * 100)}%`,
            ),
      });
    });
    return ok ? result : null;
  },
};
