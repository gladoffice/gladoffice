/** Convert tab actions: images ↔ PDF, text, image extraction, Office bridge, OCR. */
import { zipSync } from 'fflate';
import { documentText, extractImages, imagesToPdf, jpegSize, officeToPdf, pdfToOffice, renderPages, encodeRgbaAsPng, OFFICE_EXTENSIONS, type ImageInput, type OfficeTarget } from '@/engine/convert';
import { ocrPages, type OcrAssets } from '@/engine/ocr';
import { decodeImageForEmbed } from '@/engine/text/util/imagePicking';
import { getPlatform, IMAGE_FILTER, type OpenedFile } from '@/platform';
import { encodeJpegInBrowser } from '@/app/document/jpegEncoder';
import { readDocument, runDocumentOp } from '@/app/document/runDocumentOp';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { t } from 'i18next';
import type { OfficeConversionOptions } from '@/engine/convert/office';

export const OFFICE_FILTER = { name: 'Office documents', extensions: [...OFFICE_EXTENSIONS] };
const ZIP_FILTER = { name: 'ZIP', extensions: ['zip'] };
const TEXT_FILTER = { name: 'Text', extensions: ['txt'] };

function baseName(): string {
  return (useDocumentStore.getState().file?.name ?? 'document').replace(/\.pdf$/i, '');
}

function mimeFor(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : ext === 'bmp' ? 'image/bmp' : 'application/octet-stream';
}

/** Decode a picked image file into an engine image (JPEGs pass through). */
export async function decodeImageInput(file: OpenedFile): Promise<ImageInput> {
  const size = jpegSize(file.bytes);
  const f = new File([file.bytes as BlobPart], file.name, { type: mimeFor(file.name) });
  const { decoded, jpegBytes } = await decodeImageForEmbed(f);
  return { name: file.name, width: decoded.width, height: decoded.height, rgba: decoded.rgba, jpeg: jpegBytes, dpi: size?.dpi };
}

/** Absolute URLs for the bundled tesseract.js assets. */
export function browserOcrAssets(): OcrAssets {
  const abs = (rel: string) => new URL(getPlatform().assetUrl(rel), location.href).href;
  return { workerPath: abs('tesseract/worker.min.js'), corePath: abs('tesseract'), langPath: abs('tessdata'), bundledLangs: ['eng'] };
}

async function withBusy<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  const ui = useUiStore.getState();
  ui.setBusy(label);
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    ui.showError(label, e instanceof Error ? e.message : String(e));
    return null;
  } finally {
    useUiStore.getState().setBusy(null);
  }
}

async function withOfficeConversion<T>(label: string, fn: (options: OfficeConversionOptions) => Promise<T>): Promise<T | null> {
  return withBusy(label, async () => {
    const controller = new AbortController();
    useUiStore.getState().setBusyCancel(() => {
      controller.abort();
      useUiStore.getState().setBusyCancel(null);
      useUiStore.getState().setBusyDetail(t('convert.officeProgress.cancelling'));
    });
    return fn({ signal: controller.signal, onProgress: ({ stage, seconds }) => {
      if (!controller.signal.aborted) useUiStore.getState().setBusyDetail(t(`convert.officeProgress.${stage}`, { seconds }));
    } });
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

  /** Pick an Office document and convert it through LibreOffice. */
  async fromOffice(): Promise<OpenedFile | null> {
    const [file] = await getPlatform().openFiles({ filters: [OFFICE_FILTER] });
    if (!file) return null;
    return withOfficeConversion('fromOffice', async (options) => ({ name: file.name.replace(/\.[^.]+$/, '') + '.pdf', bytes: await officeToPdf(getPlatform(), file, options) }));
  },

  async toOffice(target: OfficeTarget): Promise<boolean> {
    const bytes = await currentDocumentBytes();
    if (!bytes) return false;
    const out = await withOfficeConversion('toOffice', (options) => pdfToOffice(getPlatform(), bytes, target, options));
    if (!out) return false;
    const label = target === 'docx' ? 'Word' : target === 'xlsx' ? 'Excel' : 'PowerPoint';
    return (await getPlatform().saveAs(`${baseName()}.${target}`, out, [{ name: label, extensions: [target] }])).ok;
  },

  async toImages(opts: { format: 'png' | 'jpeg'; dpi: number; pages: number[]; quality?: number }): Promise<boolean> {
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
          if (opts.format === 'jpeg') bytes = await encodeJpegInBrowser(rgba, p.width, p.height, opts.quality ?? 90);
          const ext = bytes ? 'jpg' : 'png';
          if (!bytes) bytes = await encodeRgbaAsPng({ rgba, width: p.width, height: p.height });
          out[`${baseName()}-${p.pageIndex + 1}.${ext}`] = bytes;
        },
        (done, total) => ui.setBusyDetail(`${done} / ${total}`),
      );
      return out;
    });
    if (!files) return false;
    const names = Object.keys(files);
    if (names.length === 1) {
      const name = names[0]!;
      const ext = name.split('.').pop()!;
      return (await getPlatform().saveAs(name, files[name]!, [{ name: ext.toUpperCase(), extensions: [ext] }])).ok;
    }
    const zip = zipSync(files, { level: 0 });
    return (await getPlatform().saveAs(`${baseName()}-images.zip`, zip, [ZIP_FILTER])).ok;
  },

  async text(pages?: number[]): Promise<string | null> {
    return readDocument('text', (doc) => documentText(doc, pages));
  },

  async toText(pages?: number[]): Promise<boolean> {
    const text = await convertActions.text(pages);
    if (text === null) return false;
    return (await getPlatform().saveAs(`${baseName()}.txt`, new TextEncoder().encode(text), [TEXT_FILTER])).ok;
  },

  async extractImages(pages?: number[]): Promise<boolean> {
    const images = await readDocument('extractImages', (doc) => extractImages(doc, pages, (done, total) => useUiStore.getState().setBusyDetail(`${done} / ${total}`)));
    if (!images) return false;
    if (!images.length) {
      useUiStore.getState().toast('info', 'No images found');
      return false;
    }
    if (images.length === 1) {
      const img = images[0]!;
      const ext = img.kind === 'jpeg' ? 'jpg' : 'png';
      return (await getPlatform().saveAs(img.name, img.bytes, [{ name: ext.toUpperCase(), extensions: [ext] }])).ok;
    }
    const files: Record<string, Uint8Array> = {};
    for (const img of images) files[img.name] = img.bytes;
    const zip = zipSync(files, { level: 0 });
    return (await getPlatform().saveAs(`${baseName()}-images.zip`, zip, [ZIP_FILTER])).ok;
  },

  async ocr(opts: { langs: string[]; pages: number[]; skipPagesWithText: boolean; dpi?: number }): Promise<{ pagesProcessed: number; pagesSkipped: number; words: number } | null> {
    let result: { pagesProcessed: number; pagesSkipped: number; words: number } | null = null;
    const ok = await runDocumentOp('ocr', async (doc) => {
      result = await ocrPages(doc, opts.pages, {
        langs: opts.langs,
        dpi: opts.dpi ?? 300,
        skipPagesWithText: opts.skipPagesWithText,
        assets: browserOcrAssets(),
        onProgress: (p) => useUiStore.getState().setBusyDetail(`${p.status} · ${p.page + 1} (${p.done + 1}/${p.total}) ${Math.round(p.progress * 100)}%`),
      });
    });
    return ok ? result : null;
  },
};
