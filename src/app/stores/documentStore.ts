import { create } from 'zustand';
import { PdfDocument, type PageInfo } from '@/engine/pdfium/document';
import type { OpenedFile } from '@/platform/types';
import { useHistoryStore } from './historyStore';

export interface DocumentState {
  doc: PdfDocument | null;
  file: OpenedFile | null;
  pages: PageInfo[];
  /** Bumped on any change that affects the whole document (page list, metadata). */
  revision: number;
  /** Bumped per page when its rendering may have changed. */
  pageRevisions: number[];
  dirty: boolean;
  loading: boolean;
  error: string | null;

  openBytes(file: OpenedFile, password?: string): Promise<void>;
  /** Replace the current document with freshly saved bytes (keeps the file identity). */
  replaceBytes(bytes: Uint8Array, password?: string): Promise<void>;
  close(): void;
  /** Signal that a page (or the whole document when omitted) changed. */
  bump(pageIndex?: number): void;
  /** Re-render a page without marking the document dirty (the editor owns dirtiness). */
  markPageChanged(pageIndex: number): void;
  refreshPages(): void;
  setDirty(dirty: boolean): void;
  setFile(file: OpenedFile | null): void;
}

export const useDocumentStore = create<DocumentState>((set, get) => ({
  doc: null,
  file: null,
  pages: [],
  revision: 0,
  pageRevisions: [],
  dirty: false,
  loading: false,
  error: null,

  async openBytes(file, password) {
    set({ loading: true, error: null });
    try {
      const doc = await PdfDocument.open(file.bytes, password);
      get().doc?.dispose();
      useHistoryStore.getState().clear();
      const pages = doc.allPageInfos();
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
        loading: false,
        error: null,
      });
    } catch (e) {
      set({ loading: false });
      throw e;
    }
  },

  async replaceBytes(bytes, password) {
    const { file } = get();
    if (!file) return;
    const doc = await PdfDocument.open(bytes, password);
    get().doc?.dispose();
    const pages = doc.allPageInfos();
    const prevRevs = get().pageRevisions;
    set({
      doc,
      file: { ...file, bytes },
      pages,
      pageRevisions: pages.map((_, i) => (prevRevs[i] ?? 0) + 1),
      revision: get().revision + 1,
    });
  },

  close() {
    get().doc?.dispose();
    useHistoryStore.getState().clear();
    set({ doc: null, file: null, pages: [], pageRevisions: [], dirty: false, error: null });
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
      });
      return;
    }
    const next = pageRevisions.slice();
    next[pageIndex] = (next[pageIndex] ?? 0) + 1;
    set({ pageRevisions: next, dirty: true });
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
}));
