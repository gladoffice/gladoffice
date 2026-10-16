// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Annotation mutations through the document pipeline, plus a per-revision read cache. */
import {
  addReply,
  createAnnotation,
  deleteAnnotation,
  ensureAnnotationThreadNames,
  readAnnotations,
  updateAnnotation,
  type AnnotationInfo,
  type AnnotationPatch,
  type AnnotationSpec,
} from '@/engine/pdfium/annots';
import type { PdfDocument } from '@/engine/pdfium/document';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { runDocumentOp, type DocumentOpGuard } from '@/app/document/runDocumentOp';

const cache = new Map<string, AnnotationInfo[]>();
let cachedDoc: PdfDocument | null = null;

/** Annotations of a page, cached until the page's revision changes. */
export function pageAnnotations(
  doc: PdfDocument,
  pageIndex: number,
  revision: number,
): AnnotationInfo[] {
  if (cachedDoc !== doc) {
    cache.clear();
    cachedDoc = doc;
  }
  const key = `${pageIndex}:${revision}`;
  let list = cache.get(key);
  if (!list) {
    // Reading every page's comments must not keep every page loaded in PDFium.
    const loaded = doc.hasLoadedPage(pageIndex);
    try {
      list = readAnnotations(doc, pageIndex);
    } catch {
      list = [];
    } finally {
      if (!loaded) doc.releasePage(pageIndex);
    }
    cache.set(key, list);
  }
  return list;
}

export function hexToRgb(hex: string) {
  const n = parseInt(hex.replace('#', ''), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(c: { r: number; g: number; b: number } | null): string | null {
  if (!c) return null;
  return `#${[c.r, c.g, c.b]
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

export const annotationActions = {
  /** Promote an imported /IRT component in one history step before margin editing. */
  async ensureName(
    pageIndex: number,
    index: number,
    guard: DocumentOpGuard = {},
  ): Promise<string | null> {
    const state = useDocumentStore.getState();
    if (!state.doc || state.doc.isDisposed) return null;
    const target = pageAnnotations(state.doc, pageIndex, state.pageRevisions[pageIndex] ?? 0).find(
      (a) => a.index === index,
    );
    if (!target || target.flags & (64 | 128)) return null;
    if (target.name) {
      try {
        guard.assertCurrent?.();
        return target.name;
      } catch {
        return null;
      }
    }
    let name = '';
    const ok = await runDocumentOp(
      'annotate',
      (doc) => {
        name = ensureAnnotationThreadNames(doc, pageIndex, index);
      },
      guard,
    );
    if (!ok || !name) return null;
    const current = useDocumentStore.getState();
    const found =
      current.doc &&
      pageAnnotations(current.doc, pageIndex, current.pageRevisions[pageIndex] ?? 0).find(
        (a) => a.name === name,
      );
    if (found) useAnnotationStore.getState().select({ pageIndex, index: found.index, name });
    return found ? name : null;
  },

  /** Create and select the new annotation. */
  async create(
    pageIndex: number,
    spec: AnnotationSpec,
    select = true,
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const author = useAnnotationStore.getState().author;
    let name = '';
    const ok = await runDocumentOp(
      'annotate',
      (doc) => {
        const idx = createAnnotation(doc, pageIndex, { author, ...spec });
        name = readAnnotations(doc, pageIndex, true).find((a) => a.index === idx)?.name ?? '';
      },
      guard,
    );
    if (ok && select && name) {
      const doc = useDocumentStore.getState().doc;
      const revision = useDocumentStore.getState().pageRevisions[pageIndex] ?? 0;
      const found = doc
        ? pageAnnotations(doc, pageIndex, revision).find((a) => a.name === name)
        : undefined;
      if (found) useAnnotationStore.getState().select({ pageIndex, index: found.index, name });
    }
    return ok;
  },

  /** Create several annotations as one history entry, unselected. */
  createMany(
    items: { pageIndex: number; spec: AnnotationSpec }[],
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const author = useAnnotationStore.getState().author;
    return runDocumentOp(
      'annotate',
      (doc) => {
        for (const { pageIndex, spec } of items)
          createAnnotation(doc, pageIndex, { author, ...spec });
      },
      guard,
    );
  },

  update(
    pageIndex: number,
    index: number,
    patch: AnnotationPatch,
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    return runDocumentOp(
      'annotate',
      (doc) => updateAnnotation(doc, pageIndex, index, patch),
      guard,
    );
  },

  async remove(pageIndex: number, index: number, guard: DocumentOpGuard = {}): Promise<boolean> {
    const ok = await runDocumentOp(
      'annotate',
      (doc) => deleteAnnotation(doc, pageIndex, index),
      guard,
    );
    if (ok) useAnnotationStore.getState().select(null);
    return ok;
  },

  reply(
    pageIndex: number,
    index: number,
    contents: string,
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const author = useAnnotationStore.getState().author;
    return runDocumentOp(
      'annotate',
      (doc) => {
        addReply(doc, pageIndex, index, contents, author);
      },
      guard,
    );
  },
};

/** Re-find the selected annotation after a document swap (indices may shift). */
export function reconcileSelection(): void {
  const { selected } = useAnnotationStore.getState();
  const doc = useDocumentStore.getState().doc;
  if (!selected || !doc) return;
  const revision = useDocumentStore.getState().pageRevisions[selected.pageIndex] ?? 0;
  const found = pageAnnotations(doc, selected.pageIndex, revision).find(
    (a) => a.name === selected.name,
  );
  if (!found) useAnnotationStore.getState().select(null);
  else if (found.index !== selected.index)
    useAnnotationStore.getState().select({ ...selected, index: found.index });
}

useDocumentStore.subscribe((state, prev) => {
  if (state.doc !== prev.doc) {
    if (!state.doc) useAnnotationStore.getState().select(null);
    else reconcileSelection();
  }
});
