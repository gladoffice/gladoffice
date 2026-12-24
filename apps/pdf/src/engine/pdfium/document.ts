// SPDX-License-Identifier: Apache-2.0
/**
 * `PdfDocument` owns one PDFium document handle plus its form-fill
 * environment and a cache of loaded page handles. Every other engine module
 * takes a `PdfDocument` and works on `doc.handle` / `doc.page(i)`.
 */
import { PdfError } from '../errors';
import { getPdfium, type Pdfium } from './module';
import { firstInfoKey } from './metadata';
import { free, readBytes, readF32, readUtf16, withAlloc, writeBytes } from './memory';
import {
  readCanonicalPdf,
  rewriteCanonicalPdf,
  get,
  set,
  type CanonicalPdf,
  type Value,
} from '../pdfdoc/compact';
import { closeXrefGaps, linkInfo } from './xref';
import { fromLatin1, toLatin1 } from '../text/pdfdoc/bytes';
import { mover, stringEncryptor } from '../pdfdoc/stringSecurity';
import { ownResources } from '../pdfdoc/own-resources';
import { withoutDeleted, type Scrub } from '../pdfdoc/scrub';
import { withCopiedFields } from '../pdfdoc/form-copy';
import { separateCopiedFields } from '../pdfdoc/form-duplicate';
import { removeFields } from '../pdfdoc/form-remove';
import type { UndrawnText } from './undrawn-text';

export type Rotation = 0 | 1 | 2 | 3;

export interface PageInfo {
  index: number;
  /** Displayed width in PDF points (after /Rotate). */
  width: number;
  /** Displayed height in PDF points (after /Rotate). */
  height: number;
  rotation: Rotation;
  label?: string;
}

interface SaveOptions {
  /** Append an incremental update instead of rewriting the whole file. */
  incremental?: boolean;
}

/** FPDF_SaveAsCopy flags. */
const FPDF_INCREMENTAL = 1;
const FPDF_NO_INCREMENTAL = 2;
const FPDF_REMOVE_SECURITY = 3;

/** FPDF_GetLastError codes. */
const FPDF_ERR_PASSWORD = 4;
const FPDF_ERR_SECURITY = 5;

/** Where the value of a set `/NeedAppearances` is, as PDFium writes it from `start` on, or -1. */
function needAppearances(bytes: Uint8Array, start: number): number {
  const found = /\/NeedAppearances (?=true[/>])/.exec(toLatin1(bytes.subarray(start)));
  return found ? start + found.index + found[0].length : -1;
}

export class PdfDocument {
  private pages = new Map<number, number>();
  private infos = new Map<number, PageInfo>();
  private fonts = new Map<string, number>();
  private redactedObjects: Set<number> | null = null;
  /** What the next full save takes out besides what nothing refers to. */
  readonly scrub: Scrub = { pages: new Set(), info: new Set() };
  private fieldTooltips = new Map<number, string>();
  private copiedFields = new Map<number, string>();
  private appearancesKept = false;
  private deletedWidgets = new Set<number>();
  private sources: { doc: PdfDocument; pages: [number, number][] }[] = [];
  private passwords = new Set<string>();
  /** By annotation object: text its font lacks, still to be drawn (undrawn-text.ts). */
  readonly undrawnText = new Map<number, UndrawnText>();
  /** Completes the bookmarks in each full save, once one was added, moved or deleted (bookmarks.ts). */
  finishOutline?: (bytes: Uint8Array) => Uint8Array;
  /** The dictionary a moved bookmark had, by PDFium's handle of the new one. */
  readonly movedBookmarks = new Map<number, Value>();
  private disposed = false;
  private formInfo: number;

  private constructor(
    readonly m: Pdfium,
    readonly handle: number,
    private bufferPtr: number,
    private bufferLen: number,
  ) {
    this.formInfo = m.PDFiumExt_OpenFormFillInfo();
    this.form = m.PDFiumExt_InitFormFillEnvironment(handle, this.formInfo);
  }

  /** Form-fill environment handle (FPDF_FORMHANDLE); 0 when unavailable. */
  readonly form: number;

  static async open(bytes: Uint8Array, password?: string): Promise<PdfDocument> {
    const m = await getPdfium();
    const ptr = writeBytes(m, bytes);
    const handle = m.FPDF_LoadMemDocument64(ptr, bytes.length, password ?? '');
    if (!handle) {
      free(m, ptr);
      const err = m.FPDF_GetLastError();
      if (err === FPDF_ERR_PASSWORD) {
        throw new PdfError(
          password ? 'WRONG_PASSWORD' : 'NEEDS_PASSWORD',
          password ? 'The password is incorrect' : 'This document is password protected',
        );
      }
      if (err === FPDF_ERR_SECURITY) {
        throw new PdfError('UNSUPPORTED_SECURITY', 'Unsupported security handler');
      }
      throw new PdfError('INVALID_FILE', 'The file is not a valid PDF', err);
    }
    const doc = new PdfDocument(m, handle, ptr, bytes.length);
    doc.rememberPassword(password ?? '');
    return doc;
  }

  get pageCount(): number {
    this.assertAlive();
    return this.m.FPDF_GetPageCount(this.handle);
  }

  /** Size of the original buffer this document was opened from. */
  get sourceLength(): number {
    return this.bufferLen;
  }

  pageInfo(index: number): PageInfo {
    this.assertAlive();
    const cached = this.infos.get(index);
    if (cached) return cached;
    if (index < 0 || index >= this.pageCount) {
      throw new PdfError('INVALID_ARGUMENT', `Page index ${index} out of range`);
    }
    const m = this.m;
    const size = withAlloc(m, 8, (ptr) => {
      if (!m.FPDF_GetPageSizeByIndexF(this.handle, index, ptr)) {
        throw new PdfError('PAGE_LOAD', `Cannot read size of page ${index + 1}`);
      }
      return { width: readF32(m, ptr), height: readF32(m, ptr + 4) };
    });
    const rotation = ((m.EPDF_GetPageRotationByIndex(this.handle, index) % 4) + 4) % 4;
    const label = readUtf16(m, (buf, len) => m.FPDF_GetPageLabel(this.handle, index, buf, len));
    const info: PageInfo = {
      index,
      width: size.width,
      height: size.height,
      rotation: rotation as Rotation,
      ...(label ? { label } : {}),
    };
    this.infos.set(index, info);
    return info;
  }

  allPageInfos(): PageInfo[] {
    const n = this.pageCount;
    const out: PageInfo[] = [];
    for (let i = 0; i < n; i++) out.push(this.pageInfo(i));
    return out;
  }

  /** Forget cached page metadata (call after page-level edits). */
  invalidatePageInfo(index?: number): void {
    if (index === undefined) this.infos.clear();
    else this.infos.delete(index);
  }

  /** Loaded page handle (FPDF_PAGE), cached until `releasePage`. */
  page(index: number): number {
    this.assertAlive();
    const cached = this.pages.get(index);
    if (cached) return cached;
    const page = this.m.FPDF_LoadPage(this.handle, index);
    if (!page) throw new PdfError('PAGE_LOAD', `Cannot load page ${index + 1}`);
    if (this.form) this.m.FORM_OnAfterLoadPage(page, this.form);
    this.pages.set(index, page);
    return page;
  }

  hasLoadedPage(index: number): boolean {
    return this.pages.has(index);
  }

  loadedPageIndices(): number[] {
    return [...this.pages.keys()].sort((a, b) => a - b);
  }

  releasePage(index: number): void {
    const page = this.pages.get(index);
    if (!page) return;
    if (this.form) this.m.FORM_OnBeforeClosePage(page, this.form);
    this.m.FPDF_ClosePage(page);
    this.pages.delete(index);
  }

  releaseAllPages(): void {
    for (const index of [...this.pages.keys()]) this.releasePage(index);
  }

  /** Serialise the document. Incremental saves append a new revision. */
  save(options: SaveOptions = {}): Uint8Array {
    this.assertAlive();
    // A tooltip needs a full rewrite; never break the signatures an incremental save keeps.
    if (options.incremental && this.fieldTooltips.size)
      throw new PdfError('UNSUPPORTED', 'A field tooltip cannot change in a signed document');
    const incremental = !!options.incremental && !this.redactedObjects;
    const bytes = this.write(incremental ? FPDF_INCREMENTAL : FPDF_NO_INCREMENTAL);
    const done = this.finishSave(bytes, incremental);
    return incremental ? done : closeXrefGaps(done);
  }

  /** Full rewrite that also drops encryption (after `EPDF_RemoveEncryption`). */
  saveWithoutSecurity(): Uint8Array {
    this.assertAlive();
    return closeXrefGaps(this.finishSave(this.write(FPDF_REMOVE_SECURITY), false));
  }

  /**
   * To copy fields from. What a save would take out is still in it: a copy's annotations are
   * found by their place on the page.
   */
  readForCopy(): CanonicalPdf {
    return readCanonicalPdf(this.finishSave(this.write(FPDF_REMOVE_SECURITY), false, true));
  }

  /** This document, closed and opened again with the resources of `pages` their own (own-resources.ts). */
  async withOwnResources(
    pages: ReadonlyMap<number, ReadonlySet<string>>,
    password?: string,
  ): Promise<PdfDocument> {
    const bytes = rewriteCanonicalPdf(this.save(), {
      mutate: (pdf) => {
        const locked = get(pdf.trailer, 'Encrypt');
        const plain = locked ? readCanonicalPdf(this.write(FPDF_REMOVE_SECURITY)) : pdf;
        ownResources(pdf, plain, pages, mover(pdf, [...this.passwords]));
      },
    });
    this.dispose();
    return PdfDocument.open(bytes, password);
  }

  private write(flags: number): Uint8Array {
    const m = this.m;
    const writer = m.PDFiumExt_OpenFileWriter();
    try {
      if (!m.FPDF_SaveAsCopy(this.handle, writer, flags))
        throw new PdfError('SAVE', 'PDFium could not serialise the document');
      const size = m.PDFiumExt_GetFileWriterSize(writer);
      return withAlloc(m, size, (out) => {
        m.PDFiumExt_GetFileWriterData(writer, out, size);
        return readBytes(m, out, size);
      });
    } finally {
      m.PDFiumExt_CloseFileWriter(writer);
    }
  }

  /**
   * Take `/NeedAppearances` out of the saves from now on: it has readers draw every field again
   * in its own font. True when the file has it and this is the first call.
   */
  keepAppearances(): boolean {
    if (this.appearancesKept) return false;
    // an incremental save writes the form's dictionary again, uncompressed
    return (this.appearancesKept =
      needAppearances(this.write(FPDF_INCREMENTAL), this.bufferLen) > 0);
  }

  get isDisposed(): boolean {
    return this.disposed;
  }

  /** Kept in memory only, like the password used to open the native document. */
  rememberPassword(password: string): void {
    this.passwords.add(password);
  }

  setFieldTooltip(fieldObject: number, text: string): void {
    if (fieldObject <= 0) throw new PdfError('INTERNAL', 'Cannot identify the form field');
    this.fieldTooltips.set(fieldObject, text);
  }

  fieldTooltip(fieldObject: number): string | undefined {
    return this.fieldTooltips.get(fieldObject);
  }

  /** Give copied widgets fields of their own, named `names`, at each full save. */
  separateCopiedFields(names: ReadonlyMap<number, string>): void {
    for (const [num, name] of names) this.copiedFields.set(num, name);
  }

  /** Drop the fields of deleted pages' `widgets`, with their values, at each full save. */
  dropWidgets(widgets: Iterable<number>): void {
    for (const num of widgets) if (num > 0) this.deletedWidgets.add(num);
  }

  /**
   * Keep a PDF whose `pages` were copied into this one (each with its copy, by object number)
   * open until this one closes: PDFium's copies of fields and pop-ups still refer to its
   * objects. Each full save then copies the fields they belong to.
   */
  keepSource(doc: PdfDocument, pages: [number, number][]): void {
    this.sources.push({ doc, pages });
  }

  private finishSave(bytes: Uint8Array, incremental: boolean, copying = false): Uint8Array {
    if (this.appearancesKept) {
      const at = needAppearances(bytes, incremental ? this.bufferLen : 0);
      // as long as `true`, so no object moves
      if (at > 0) bytes.set(fromLatin1('null'), at);
    }
    bytes = linkInfo(bytes, () => firstInfoKey(this));
    // a rewrite would break the signatures an incremental save keeps
    if (incremental) return bytes;
    if (this.finishOutline) bytes = this.finishOutline(bytes);
    if (this.copiedFields.size) bytes = separateCopiedFields(bytes, this.copiedFields);
    // before added fields take their names, so a replaced page's names are free
    const added = this.sources.flatMap(({ pages }) => pages.map(([, copy]) => copy));
    if (this.deletedWidgets.size) bytes = removeFields(bytes, this.deletedWidgets, added);
    if (this.sources.length)
      bytes = withCopiedFields(
        bytes,
        this.sources.map(({ doc, pages }) => ({
          source: () => doc.readForCopy(),
          pages,
        })),
      );
    const readable = () => readCanonicalPdf(this.write(FPDF_REMOVE_SECURITY));
    if (!copying || this.redactedObjects)
      bytes = withoutDeleted(bytes, this.scrub, readable, this.redactedObjects);
    if (!this.fieldTooltips.size) return bytes;
    return rewriteCanonicalPdf(bytes, {
      mutate: (pdf) => {
        const encrypt = stringEncryptor(pdf, [...this.passwords]);
        const numbers = new Set(pdf.numbers);
        for (const [num, text] of this.fieldTooltips) {
          if (!numbers.has(num) || this.redactedObjects?.has(num)) continue;
          const field = pdf.object(num);
          set(field.value, 'TU', encrypt(text, num, field.gen));
        }
        for (const num of pdf.numbers) {
          const object = pdf.object(num).value;
          const parent = get(object, 'Parent');
          const subtype = get(object, 'Subtype');
          if (
            subtype?.kind === 'atom' &&
            subtype.raw === '/Widget' &&
            parent?.kind === 'ref' &&
            this.fieldTooltips.has(parent.num)
          )
            set(object, 'TU', undefined);
        }
      },
    });
  }

  /** Redactions always rewrite, dropping old revisions and unreachable objects. */
  excludeRedactedObjects(objects: Iterable<number>): void {
    this.redactedObjects ??= new Set();
    for (const num of objects) if (num > 0) this.redactedObjects.add(num);
  }

  /**
   * Drop other copies of removed content at save (scrub.ts), in a full rewrite: an
   * incremental save would keep the old objects readable in the earlier revision.
   */
  scrubOnSave(change: { pageIndices?: number[]; xfa?: boolean; xmp?: boolean }): void {
    this.excludeRedactedObjects([]);
    for (const index of change.pageIndices ?? []) {
      const num = this.m.EPDFDoc_GetPageObjectNumberByIndex(this.handle, index);
      if (num > 0) this.scrub.pages.add(num);
    }
    if (change.xfa) this.scrub.xfa = true;
    if (change.xmp) this.scrub.xmp = true;
  }

  /** Share embedded font programs across text objects (especially OCR words). */
  font(key: string, load: () => number): number {
    this.assertAlive();
    const existing = this.fonts.get(key);
    if (existing) return existing;
    const font = load();
    if (font) this.fonts.set(key, font);
    return font;
  }

  dispose(): void {
    if (this.disposed) return;
    this.passwords.clear();
    this.fieldTooltips.clear();
    this.disposed = true;
    this.releaseAllPages();
    if (this.form) this.m.PDFiumExt_ExitFormFillEnvironment(this.form);
    if (this.formInfo) this.m.PDFiumExt_CloseFormFillInfo(this.formInfo);
    for (const font of this.fonts.values()) this.m.FPDFFont_Close(font);
    this.fonts.clear();
    this.m.FPDF_CloseDocument(this.handle);
    for (const { doc } of this.sources) doc.dispose();
    this.sources = [];
    free(this.m, this.bufferPtr);
    this.bufferPtr = 0;
  }

  private assertAlive(): void {
    if (this.disposed) throw new PdfError('INTERNAL', 'Document has been disposed');
  }
}
