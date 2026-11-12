// SPDX-License-Identifier: Apache-2.0
/**
 * Turn the Add files list into pages (docs/spec/editors.md, PDF ribbon and adding
 * pages): every entry is made a PDF first, then the pages go into the open document
 * (Insert) or a new one (Create). Converters load on first use.
 */
import { t } from 'i18next';
import { A4, LETTER, createBlankDocument } from '@/engine/pdfium/create';
import { PdfDocument } from '@/engine/pdfium/document';
import { deletePages, importPages, insertBlankPage } from '@/engine/pdfium/pages';
import { isPdfError } from '@/engine/errors';
import { imagesToPdf, jpegSize, pictureToImage, type ImageInput } from '@/engine/convert';
import { decodeImageForEmbed } from '@/engine/text/util/imagePicking';
import { getPlatform } from '@/platform';
import { UserFacingError, errorMessage } from '@/app/error-message';
import {
  OFFICE_KINDS,
  pageIndices,
  type AddFilesOptions,
  type BlankSize,
  type Entry,
  type FileEntry,
} from './model';

/** One entry, ready to go into a document. */
export type Piece =
  | { type: 'pdf'; name: string; bytes: Uint8Array; password?: string; indices?: number[] }
  | { type: 'blank'; count: number; size: { width: number; height: number } };

const HTML_MARGIN = 36;
const MAX_TEXT_BYTES = 5 * 1024 * 1024;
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
  const { decoded, jpegBytes } = await decodeImageForEmbed(blob);
  return {
    name: file.name,
    width: decoded.width,
    height: decoded.height,
    rgba: decoded.rgba,
    jpeg: jpegBytes,
    dpi: size?.dpi,
  };
}

/**
 * The picture editor's decoder (docs/spec/conversions.md, 8. PDF), loaded only for the
 * pictures the browser does not draw. The package exports no `decode`, so its codec
 * module is imported by path.
 */
async function loadPictureDecoder() {
  const { decode } = await import('../../../../../packages/picture-editor/src/codec');
  return async (picture: Blob) => (await decode(picture)).pixels;
}

function text(entry: FileEntry): string {
  if (entry.bytes.length > MAX_TEXT_BYTES) throw new UserFacingError(t('html.tooLarge'));
  return new TextDecoder('utf-8').decode(entry.bytes);
}

/** A converted file's PDF bytes. */
async function toPdf(
  entry: FileEntry,
  options: AddFilesOptions,
  signal: AbortSignal | undefined,
  onProgress: ((done: number, total: number) => void) | undefined,
): Promise<Uint8Array> {
  switch (entry.kind) {
    case 'pdf':
      return entry.bytes;
    case 'image':
      return imagesToPdf([await pictureToImage(entry, decodeImageInput, loadPictureDecoder)], {
        pageSize: options.imagePage,
        margin: options.imageMargin * MM,
      });
    case 'html':
    case 'markdown': {
      let html = text(entry);
      if (entry.kind === 'markdown') {
        const { marked } = await import('marked');
        html = await marked.parse(html, { async: true });
      }
      const { htmlToPdf } = await import('@/engine/convert/html');
      return htmlToPdf(html, {
        pageSize: options.paper,
        margin: HTML_MARGIN,
        ...(signal ? { signal } : {}),
        ...(onProgress ? { onProgress } : {}),
      });
    }
    default: {
      const convert = getPlatform().convertToPdf;
      if (!OFFICE_KINDS.includes(entry.kind) || !convert)
        throw new UserFacingError(t('addFiles.error.noOffice'));
      return convert(
        { name: entry.name, bytes: entry.bytes },
        { ...(signal ? { signal } : {}), ...(onProgress ? { onProgress } : {}) },
      );
    }
  }
}

/** Page size of a blank entry; `current` is the open document's current page. */
function blankSize(
  size: BlankSize,
  current?: { width: number; height: number },
): { width: number; height: number } {
  return size === 'letter' ? LETTER : size === 'a4' || !current ? A4 : current;
}

/** Read a PDF entry's page count; `locked` when it needs a (different) password. */
async function readPageCount(
  bytes: Uint8Array,
  password?: string,
): Promise<{ pageCount: number | null; locked: boolean }> {
  try {
    const doc = await PdfDocument.open(bytes, password);
    try {
      return { pageCount: doc.pageCount, locked: false };
    } finally {
      doc.dispose();
    }
  } catch (error) {
    if (isPdfError(error, 'NEEDS_PASSWORD') || isPdfError(error, 'WRONG_PASSWORD'))
      return { pageCount: null, locked: true };
    throw error;
  }
}

/**
 * Make every entry a piece, in order. `onFile` reports which file is converting.
 * A failure names the file: nothing is added when one fails.
 */
export async function preparePieces(
  entries: readonly Entry[],
  options: AddFilesOptions,
  run: {
    signal?: AbortSignal;
    currentPage?: { width: number; height: number };
    onFile?: (name: string, index: number, total: number) => void;
    onProgress?: (done: number, total: number) => void;
  } = {},
): Promise<Piece[]> {
  const pieces: Piece[] = [];
  const files = entries.filter((entry): entry is FileEntry => entry.type === 'file');
  for (const entry of entries) {
    run.signal?.throwIfAborted();
    if (entry.type === 'blank') {
      pieces.push({
        type: 'blank',
        count: entry.count,
        size: blankSize(entry.size, run.currentPage),
      });
      continue;
    }
    run.onFile?.(entry.name, files.indexOf(entry) + 1, files.length);
    try {
      const bytes = await toPdf(entry, options, run.signal, run.onProgress);
      run.signal?.throwIfAborted();
      const password = entry.kind === 'pdf' ? entry.password : undefined;
      let indices: number[] | undefined;
      // a PDF is read first, so a missing password names its file
      if (entry.kind === 'pdf' || entry.range.trim()) {
        const { pageCount, locked } = await readPageCount(bytes, password);
        if (locked) throw new UserFacingError(t('addFiles.error.password'));
        indices = pageIndices(entry, pageCount ?? 0);
      }
      pieces.push({
        type: 'pdf',
        name: entry.name,
        bytes,
        ...(password ? { password } : {}),
        ...(indices ? { indices } : {}),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      if (run.signal?.aborted) throw run.signal.reason;
      throw new UserFacingError(
        t('addFiles.error.file', {
          name: entry.name,
          reason:
            error instanceof RangeError
              ? t('addFiles.error.outside')
              : error instanceof Error && error.name === 'HeicUnsupported'
                ? t('addFiles.error.heic')
                : isPdfError(error, 'INVALID_FILE') || isPdfError(error, 'UNSUPPORTED_SECURITY')
                  ? t('addFiles.error.unreadable')
                  : errorMessage(error),
        }),
      );
    }
  }
  return pieces;
}

/** Put the pieces into `doc` from page `at` on; returns the number of pages added. */
export async function insertPieces(
  doc: PdfDocument,
  pieces: readonly Piece[],
  at: number,
): Promise<number> {
  let index = at;
  for (const piece of pieces) {
    if (piece.type === 'blank') {
      for (let k = 0; k < piece.count; k++) insertBlankPage(doc, index++, piece.size);
    } else {
      index += await importPages(doc, piece.bytes, index, piece.indices, piece.password);
    }
  }
  return index - at;
}

/** A new PDF made of the pieces. */
export async function buildPdf(pieces: readonly Piece[]): Promise<Uint8Array> {
  // PDFium cannot open a document without pages: start with one and drop it.
  const doc = await PdfDocument.open(await createBlankDocument(1));
  try {
    const added = await insertPieces(doc, pieces, 1);
    if (!added) throw new UserFacingError(t('addFiles.error.empty'));
    deletePages(doc, [0]);
    return doc.save();
  } finally {
    doc.dispose();
  }
}
