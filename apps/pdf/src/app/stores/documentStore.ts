// SPDX-License-Identifier: Apache-2.0
import { yieldToMain } from '@gladoffice/platform/yield-to-main';
import { createStore } from '@/app/stores/store.svelte';
import { PdfDocument, type PageInfo } from '@/engine/pdfium/document';
import { userPermissions } from '@/engine/pdfium/security';
import { resetFallbackFonts } from '@/engine/fonts/fallback';
import type { OpenedFile } from '@/platform/types';
import { historyStore } from './historyStore';

interface DocumentState {
  doc: PdfDocument | null;
  /** Logical open session; stable through edits, undo and Save As. */
  sourceGeneration: number;
  file: OpenedFile | null;
  pages: PageInfo[];
  /** Bumped on any change that affects the whole document (page list, metadata). */
  revision: number;
  /** Bumped per page when its rendering may have changed. */
  pageRevisions: number[];
  dirty: boolean;
  /** Password the document was opened with (kept so re-opens after saves work). */
  password: string | undefined;
  /** True while `file.bytes` is exactly the serialised state of `doc` (no re-serialisation needed to save). */
  synced: boolean;
  loading: boolean;
  error: string | null;
  /** The user allowed this document's form scripts to run (off for every newly opened document). */
  formScripts: boolean;
  /** The "this form has scripts" hint was already shown for this document. */
  formScriptsHinted: boolean;

  /** False when a newer open, `cancelOpen` or `close` came first. */
  openBytes(file: OpenedFile, password?: string): Promise<boolean>;
  /** Give up the open still going on; the document shown stays. */
  cancelOpen(): void;
  /**
   * Replace the current document with freshly saved bytes (keeps the file
   * identity). `password`: undefined keeps the stored one, null clears it. PDFium opens `repaired`
   * instead, which never becomes the file.
   */
  replaceBytes(
    bytes: Uint8Array,
    password?: string | null,
    assertCurrent?: () => void,
    onCommitted?: (document: PdfDocument) => void,
    repaired?: Uint8Array,
  ): Promise<PdfDocument | null>;
  close(): void;
  /** Signal that a page (or the whole document when omitted) changed. */
  bump(pageIndex?: number): void;
  /** Re-render a page without marking the document dirty (the editor owns dirtiness). */
  markPageChanged(pageIndex: number): void;
  refreshPages(): void;
  setDirty(dirty: boolean): void;
  setFile(file: OpenedFile | null): void;
  /** The open document was saved as `file` (its exact serialisation): clean and synced. */
  markSaved(file: OpenedFile): void;
  setFormScripts(on: boolean): void;
}

/** The pages of 2,000 take most of a second: read a hundred at a time, while still `wanted`. */
async function readPageInfos(doc: PdfDocument, wanted: () => boolean): Promise<PageInfo[]> {
  const pages: PageInfo[] = [];
  while (wanted() && pages.length < doc.pageCount) {
    pages.push(doc.pageInfo(pages.length));
    if (pages.length % 100 === 0) await yieldToMain();
  }
  return pages;
}

export const documentStore = createStore<DocumentState>((set, get) => ({
  doc: null,
  sourceGeneration: 0,
  file: null,
  pages: [],
  revision: 0,
  pageRevisions: [],
  dirty: false,
  password: undefined,
  synced: true,
  loading: false,
  error: null,
  formScripts: false,
  formScriptsHinted: false,

  async openBytes(file, password) {
    const sourceGeneration = get().sourceGeneration + 1;
    const wanted = () => get().sourceGeneration === sourceGeneration;
    set({ sourceGeneration, loading: true, error: null });
    try {
      const doc = await PdfDocument.open(file.bytes, password);
      let pages: PageInfo[];
      try {
        pages = await readPageInfos(doc, wanted);
      } catch (error) {
        doc.dispose();
        throw error;
      }
      if (!wanted()) {
        doc.dispose();
        return false;
      }
      get().doc?.dispose();
      historyStore.getState().clear();
      resetFallbackFonts();
      const prevRevs = get().pageRevisions;
      set({
        doc,
        file,
        pages,
        // Monotonic per page: a swapped document must repaint even when the
        // page count and sizes are unchanged.
        pageRevisions: pages.map((_, i) => (prevRevs[i] ?? 0) + 1),
        revision: get().revision + 1,
        dirty: false,
        password,
        synced: true,
        loading: false,
        error: null,
        formScripts: false,
        formScriptsHinted: false,
      });
      return true;
    } catch (e) {
      if (!wanted()) return false;
      set({ loading: false });
      throw e;
    }
  },

  cancelOpen() {
    if (get().loading) set({ sourceGeneration: get().sourceGeneration + 1, loading: false });
  },

  async replaceBytes(bytes, password, assertCurrent, onCommitted, repaired = bytes) {
    const { file, doc: previous, sourceGeneration, loading } = get();
    if (!file || !previous || loading) return null;
    const pw = password === undefined ? get().password : password === null ? undefined : password;
    const doc = await PdfDocument.open(repaired, pw);
    if (
      get().sourceGeneration !== sourceGeneration ||
      get().doc !== previous ||
      !get().file ||
      get().loading
    ) {
      doc.dispose();
      return null;
    }
    let pages: PageInfo[];
    try {
      pages = doc.allPageInfos();
      assertCurrent?.();
    } catch (error) {
      doc.dispose();
      throw error;
    }
    previous.dispose();
    const prevRevs = get().pageRevisions;
    set({
      doc,
      file: { ...get().file!, bytes },
      pages,
      pageRevisions: pages.map((_, i) => (prevRevs[i] ?? 0) + 1),
      revision: get().revision + 1,
      password: pw,
      synced: true,
    });
    onCommitted?.(doc);
    return doc;
  },

  close() {
    get().doc?.dispose();
    historyStore.getState().clear();
    resetFallbackFonts();
    set({
      sourceGeneration: get().sourceGeneration + 1,
      loading: false,
      doc: null,
      file: null,
      pages: [],
      pageRevisions: [],
      dirty: false,
      password: undefined,
      synced: true,
      error: null,
      formScripts: false,
      formScriptsHinted: false,
    });
  },

  bump(pageIndex) {
    const { pageRevisions, revision, doc } = get();
    if (pageIndex === undefined) {
      doc?.invalidatePageInfo();
      const pages = doc ? doc.allPageInfos() : [];
      set({
        revision: revision + 1,
        pages,
        pageRevisions: pages.map((_, i) => (pageRevisions[i] ?? 0) + 1),
        dirty: true,
        synced: false,
      });
      return;
    }
    const next = pageRevisions.slice();
    next[pageIndex] = (next[pageIndex] ?? 0) + 1;
    set({ pageRevisions: next, dirty: true, synced: false });
  },

  markPageChanged(pageIndex) {
    const next = get().pageRevisions.slice();
    next[pageIndex] = (next[pageIndex] ?? 0) + 1;
    set({ pageRevisions: next });
  },

  refreshPages() {
    const { doc, pageRevisions } = get();
    if (!doc) return;
    doc.invalidatePageInfo();
    const pages = doc.allPageInfos();
    set({
      pages,
      pageRevisions: pages.map((_, i) => pageRevisions[i] ?? 0),
      revision: get().revision + 1,
    });
  },

  setDirty(dirty) {
    set({ dirty });
  },

  setFile(file) {
    set({ file });
  },

  markSaved(file) {
    set({ file, synced: true, dirty: false });
  },

  setFormScripts(formScripts) {
    set({ formScripts, formScriptsHinted: true });
  },
}));

/** Whether a control whose action needs `permission` is on: an open document that allows it. */
export function documentAllows(permission: 'modify' | 'copy' | 'assemble'): boolean {
  const { doc } = documentStore.current;
  return !!doc && !doc.isDisposed && userPermissions(doc)[permission];
}
