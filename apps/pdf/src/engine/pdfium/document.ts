// SPDX-License-Identifier: Apache-2.0
/**
 * `PdfDocument` owns one PDFium document handle plus its form-fill
 * environment and a cache of loaded page handles. Every other engine module
 * takes a `PdfDocument` and works on `doc.handle` / `doc.page(i)`.
 */
import { PdfError } from '../errors';
import { getPdfium, type Pdfium } from './module';
import { firstInfoKey } from './metadata';
import { free, readF32, readUtf16, withAlloc, writeBytes } from './memory';
import { FULL, INCREMENTAL, WITHOUT_SECURITY, writeDocument } from './write';
import { readCanonicalPdf, type CanonicalPdf, type Value } from '../pdfdoc/compact';
import { finishSave, needAppearances, needsReadable, type RawSave } from '../pdfdoc/finish-save';
import { holds } from '../text/pdfdoc/bytes';
import { hasFormattedDrawing, redrawFields } from './forms';
import { hasPackedObjects } from './xref';
import { labelNames, type PageLabels } from '../pdfdoc/page-labels';
import type { Scrub } from '../pdfdoc/scrub';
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
  /** A full rewrite that also drops encryption (after `EPDF_RemoveEncryption`). */
  withoutSecurity?: boolean;
  /** Every object in the open, as `readCanonicalPdf` needs them. */
  open?: boolean;
}

/** FPDF_GetLastError codes. */
const FPDF_ERR_PASSWORD = 4;
const FPDF_ERR_SECURITY = 5;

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
  /** What completes the bookmarks in each full save, once one was added, moved or deleted (bookmarks.ts). */
  outlineStyles?: () => (Value | undefined)[];
  /** Set by the first change of the pages, so that each full save labels them (page-labels.ts). */
  pageLabels?: PageLabels;
  /** The dictionary a moved bookmark had, by PDFium's handle of the new one. */
  readonly movedBookmarks = new Map<number, Value>();
  private disposed = false;
  private formInfo: number;
  private formless: boolean;

  private constructor(
    readonly m: Pdfium,
    readonly handle: number,
    private bufferPtr: number,
    private bufferLen: number,
    private packed: boolean,
  ) {
    this.formless = m.FPDF_GetFormType(handle) === 0;
    this.formInfo = m.PDFiumExt_OpenFormFillInfo();
    this.form = m.PDFiumExt_InitFormFillEnvironment(handle, this.formInfo);
  }

  /** Form-fill environment handle (FPDF_FORMHANDLE); 0 when unavailable. */
  readonly form: number;

  static async open(bytes: Uint8Array, password?: string): Promise<PdfDocument> {
    const m = await getPdfium();
    let doc = PdfDocument.load(m, bytes, password);
    // PDFium replaces custom drawings at page load, so a scripted form needs the redraw first.
    if (
      !doc.formless &&
      (doc.packed || holds(bytes, /\/NeedAppearances\s+true/)) &&
      hasFormattedDrawing(doc)
    ) {
      const raw = doc.rawSave({ incremental: true });
      if (needAppearances(raw.bytes, bytes.length) > 0) {
        doc.dispose();
        doc = PdfDocument.load(m, finishSave({ ...raw, keepAppearances: true }), password);
        redrawFields(doc);
      }
    }
    return doc;
  }

  private static load(m: Pdfium, bytes: Uint8Array, password?: string): PdfDocument {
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
    const doc = new PdfDocument(m, handle, ptr, bytes.length, hasPackedObjects(bytes));
    doc.rememberPassword(password ?? '');
    return doc;
  }

  /** A new document, still without pages. */
  static empty(m: Pdfium): PdfDocument {
    const handle = m.FPDF_CreateNewDocument();
    if (!handle) throw new PdfError('INTERNAL', 'FPDF_CreateNewDocument failed');
    return new PdfDocument(m, handle, 0, 0, false);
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
    const raw = this.rawSave(options);
    return finishSave(options.open ? { ...raw, packed: false } : raw);
  }

  /** The part of `save` that needs PDFium; `finishSave` does the rest, in a worker too. */
  rawSave(options: SaveOptions = {}): RawSave {
    // A tooltip needs a full rewrite; never break the signatures an incremental save keeps.
    if (options.incremental && this.fieldTooltips.size)
      throw new PdfError('UNSUPPORTED', 'A field tooltip cannot change in a signed document');
    if (options.withoutSecurity) return this.raw(WITHOUT_SECURITY);
    return this.raw(options.incremental && !this.redactedObjects ? INCREMENTAL : FULL);
  }

  saveWithoutSecurity(): Uint8Array {
    return this.save({ withoutSecurity: true });
  }

  /**
   * To copy fields from, or to see what a page draws with. What a save would take out is still in
   * it: a copy's annotations are found by their place on the page.
   */
  readForCopy(): CanonicalPdf {
    return readCanonicalPdf(finishSave(this.raw(WITHOUT_SECURITY, true)));
  }

  private raw(flags: number, copying = false): RawSave {
    this.assertAlive();
    const bytes = this.write(flags);
    const raw: RawSave = {
      bytes,
      copying,
      scrub: this.scrub,
      keepAppearances: this.appearancesKept,
      newForm: this.formless && this.m.FPDF_GetFormType(this.handle) !== 0,
      infoKey: firstInfoKey(this),
    };
    if (flags === INCREMENTAL) return { ...raw, appendedAt: this.bufferLen };
    return {
      ...raw,
      // a copy is read again at once, object by object
      packed: this.packed && !copying,
      ...(needsReadable(bytes, this.scrub) ? { readable: this.write(WITHOUT_SECURITY) } : {}),
      removed: this.redactedObjects,
      outline: this.outlineStyles?.(),
      labels: this.pageLabels?.used && !copying ? labelNames(this) : undefined,
      copiedFields: this.copiedFields,
      deletedWidgets: this.deletedWidgets,
      sources: this.sources.map(({ doc, pages }) => ({
        raw: doc.raw(WITHOUT_SECURITY, true),
        pages,
      })),
      tooltips: this.fieldTooltips,
      passwords: [...this.passwords],
    };
  }

  private write(flags: number): Uint8Array {
    return writeDocument(this.m, this.handle, flags, this.bufferLen);
  }

  /**
   * Take `/NeedAppearances` out of the saves from now on: it has readers draw every field again
   * in its own font. True when the file has it and this is the first call.
   */
  keepAppearances(): boolean {
    if (this.appearancesKept) return false;
    // an incremental save writes the form's dictionary again, uncompressed
    return (this.appearancesKept = needAppearances(this.write(INCREMENTAL), this.bufferLen) > 0);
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
