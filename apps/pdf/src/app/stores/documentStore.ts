// SPDX-License-Identifier: Apache-2.0
import { pdfMutationGate } from '@/app/document/mutation-reservation';
import { create } from 'zustand';
import { deferStagedPublications } from '@/app/document/commit-publication';
import { PdfDocument, type PageInfo } from '@/engine/pdfium/document';
import type { OpenedFile } from '@/platform/types';
import { useHistoryStore } from './historyStore';

export interface DocumentState {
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

  openBytes(file: OpenedFile, password?: string): Promise<void>;
  /**
   * Replace the current document with freshly saved bytes (keeps the file
   * identity). `password`: undefined keeps the stored one, null clears it.
   */
  replaceBytes(
    bytes: Uint8Array,
    password?: string | null,
    assertCurrent?: () => void,
    onCommitted?: (document: PdfDocument) => void,
  ): Promise<PdfDocument | null>;
  close(): void;
  /** Signal that a page (or the whole document when omitted) changed. */
  bump(pageIndex?: number): void;
  /** Re-render a page without marking the document dirty (the editor owns dirtiness). */
  markPageChanged(pageIndex: number): void;
  refreshPages(): void;
  setDirty(dirty: boolean): void;
  setFile(file: OpenedFile | null): void;
  setFormScripts(on: boolean): void;
}

export const useDocumentStore = create<DocumentState>((set, get, api) => {
  deferStagedPublications(api);
  return {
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
      const mutationLease = pdfMutationGate.enter();
      try {
        const sourceGeneration = get().sourceGeneration + 1;
        set({ sourceGeneration, loading: true, error: null });
        try {
          const doc = await PdfDocument.open(file.bytes, password);
          if (get().sourceGeneration !== sourceGeneration) {
            doc.dispose();
            return;
          }
          let pages: PageInfo[];
          try {
            pages = doc.allPageInfos();
          } catch (error) {
            doc.dispose();
            throw error;
          }
          get().doc?.dispose();
          useHistoryStore.getState().clear();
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
        } catch (e) {
          if (get().sourceGeneration !== sourceGeneration) return;
          set({ loading: false });
          throw e;
        }
      } finally {
        mutationLease?.release();
      }
    },

    async replaceBytes(bytes, password, assertCurrent, onCommitted) {
      const mutationLease = pdfMutationGate.enter();
      try {
        const { file, doc: previous, sourceGeneration, loading } = get();
        if (!file || !previous || loading) return null;
        const pw =
          password === undefined ? get().password : password === null ? undefined : password;
        const doc = await PdfDocument.open(bytes, pw);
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
      } finally {
        mutationLease?.release();
      }
    },

    close() {
      const mutationLease = pdfMutationGate.enter();
      try {
        get().doc?.dispose();
        useHistoryStore.getState().clear();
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
      } finally {
        mutationLease?.release();
      }
    },

    bump(pageIndex) {
      const mutationLease = pdfMutationGate.enter();
      try {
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
      } finally {
        mutationLease?.release();
      }
    },

    markPageChanged(pageIndex) {
      const mutationLease = pdfMutationGate.enter();
      try {
        const next = get().pageRevisions.slice();
        next[pageIndex] = (next[pageIndex] ?? 0) + 1;
        set({ pageRevisions: next });
      } finally {
        mutationLease?.release();
      }
    },

    refreshPages() {
      const mutationLease = pdfMutationGate.enter();
      try {
        const { doc, pageRevisions } = get();
        if (!doc) return;
        doc.invalidatePageInfo();
        const pages = doc.allPageInfos();
        set({
          pages,
          pageRevisions: pages.map((_, i) => pageRevisions[i] ?? 0),
          revision: get().revision + 1,
        });
      } finally {
        mutationLease?.release();
      }
    },

    setDirty(dirty) {
      const mutationLease = pdfMutationGate.enter();
      try {
        set({ dirty });
      } finally {
        mutationLease?.release();
      }
    },

    setFile(file) {
      const mutationLease = pdfMutationGate.enter();
      try {
        set({ file });
      } finally {
        mutationLease?.release();
      }
    },

    setFormScripts(formScripts) {
      const mutationLease = pdfMutationGate.enter();
      try {
        set({ formScripts, formScriptsHinted: true });
      } finally {
        mutationLease?.release();
      }
    },
  };
});
