// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Annotation mutations through the document pipeline, plus a per-revision read cache. */
import { formatHex, parseHexColor } from '@gladoffice/ui/color';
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
import { documentStore } from '@/app/stores/documentStore';
import { annotationStore } from '@/app/stores/annotationStore';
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

/** A colour input's value as RGB 0-255 (with or without '#'); black for anything else. */
export function hexToRgb(hex: string) {
  const { r, g, b } = parseHexColor(hex.startsWith('#') ? hex : `#${hex}`) ?? { r: 0, g: 0, b: 0 };
  return { r, g, b };
}

export function rgbToHex(c: { r: number; g: number; b: number } | null): string | null {
  return c ? formatHex(c) : null;
}

export const annotationActions = {
  /** Promote an imported /IRT component in one history step before margin editing. */
  async ensureName(
    pageIndex: number,
    index: number,
    guard: DocumentOpGuard = {},
  ): Promise<string | null> {
    const state = documentStore.getState();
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
    const current = documentStore.getState();
    const found =
      current.doc &&
      pageAnnotations(current.doc, pageIndex, current.pageRevisions[pageIndex] ?? 0).find(
        (a) => a.name === name,
      );
    if (found) annotationStore.getState().select({ pageIndex, index: found.index, name });
    return found ? name : null;
  },

  /** Create and select the new annotation. */
  async create(
    pageIndex: number,
    spec: AnnotationSpec,
    select = true,
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const author = authorFor(guard);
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
      const doc = documentStore.getState().doc;
      const revision = documentStore.getState().pageRevisions[pageIndex] ?? 0;
      const found = doc
        ? pageAnnotations(doc, pageIndex, revision).find((a) => a.name === name)
        : undefined;
      if (found) annotationStore.getState().select({ pageIndex, index: found.index, name });
    }
    return ok;
  },

  /** Create several annotations as one history entry, unselected. */
  createMany(
    items: { pageIndex: number; spec: AnnotationSpec }[],
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const author = authorFor(guard);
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
    if (ok) annotationStore.getState().select(null);
    return ok;
  },

  reply(
    pageIndex: number,
    index: number,
    contents: string,
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const author = authorFor(guard);
    return runDocumentOp(
      'annotate',
      (doc) => {
        addReply(doc, pageIndex, index, contents, author);
      },
      guard,
    );
  },
};

/** The user's annotation author; an AI run's edits say "AI" when none is set. */
function authorFor(guard: DocumentOpGuard): string {
  return annotationStore.getState().author || (guard.run ? 'AI' : '');
}

/** Re-find the selected annotation after a document swap (indices may shift). */
function reconcileSelection(): void {
  const { selected } = annotationStore.getState();
  const doc = documentStore.getState().doc;
  if (!selected || !doc) return;
  const revision = documentStore.getState().pageRevisions[selected.pageIndex] ?? 0;
  const found = pageAnnotations(doc, selected.pageIndex, revision).find(
    (a) => a.name === selected.name,
  );
  if (!found) annotationStore.getState().select(null);
  else if (found.index !== selected.index)
    annotationStore.getState().select({ ...selected, index: found.index });
}

documentStore.subscribe((state, prev) => {
  if (state.doc !== prev.doc) {
    if (!state.doc) annotationStore.getState().select(null);
    else reconcileSelection();
  }
});
