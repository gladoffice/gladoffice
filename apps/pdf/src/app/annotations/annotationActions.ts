// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Annotation mutations through the document pipeline, plus a per-revision read cache. */
import {
  ensureAnnotationThreadNames,
  mayHaveAnnotations,
  newAnnotName,
  readAnnotations,
  type AnnotationInfo,
  type AnnotationPatch,
  type AnnotationSpec,
} from '@/engine/pdfium/annots';
import type { PdfDocument } from '@/engine/pdfium/document';
import { annotates } from '@/app/document/edits';
import { documentStore } from '@/app/stores/documentStore';
import { createStore } from '@/app/stores/store.svelte';
import { annotationStore, isAnnotation } from '@/app/stores/annotationStore';
import { runDocumentOp, runEdit, type DocumentOpGuard } from '@/app/document/runDocumentOp';
import { commitTyped } from '@/app/document/turns';

const cache = new Map<string, AnnotationInfo[]>();
let cachedDoc: PdfDocument | null = null;

/** Changes that are being made. A store of its own, as every view of the annotations reads it. */
const asked = createStore(() => ({
  changes: [] as { source: number; pageIndex: number; index: number; shown: AnnotationPatch }[],
}));

/**
 * Annotations of a page, cached until the page's revision changes, each as the person last
 * changed it: the next change starts from what is seen, also while the PDF does not hold it yet.
 */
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
      list = mayHaveAnnotations(doc, pageIndex) ? readAnnotations(doc, pageIndex) : [];
    } catch {
      list = [];
    } finally {
      if (!loaded) doc.releasePage(pageIndex);
    }
    cache.set(key, list);
  }
  const { sourceGeneration } = documentStore.getState();
  const changes = asked.current.changes.filter(
    (change) => change.source === sourceGeneration && change.pageIndex === pageIndex,
  );
  if (!changes.length) return list;
  return list.map((info) =>
    changes.reduce(
      (seen, { index, shown }) => (index === info.index ? { ...seen, ...shown } : seen),
      info,
    ),
  );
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

function annotationsOn(pageIndex: number): AnnotationInfo[] {
  const { doc, pageRevisions } = documentStore.getState();
  return doc && !doc.isDisposed
    ? pageAnnotations(doc, pageIndex, pageRevisions[pageIndex] ?? 0)
    : [];
}

export const annotationActions = {
  /** Promote an imported /IRT component in one history step before margin editing. */
  async ensureName(
    pageIndex: number,
    index: number,
    guard: DocumentOpGuard = {},
  ): Promise<string | null> {
    const target = annotationsOn(pageIndex).find((a) => a.index === index);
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
      annotates([pageIndex]),
      (doc) => {
        name = ensureAnnotationThreadNames(doc, pageIndex, index);
      },
      guard,
    );
    if (!ok || !name) return null;
    const found = annotationsOn(pageIndex).find((a) => a.name === name);
    if (found) annotationStore.getState().select(placeOf(pageIndex, found));
    return found ? name : null;
  },

  /** Create and select the new annotation. */
  async create(
    pageIndex: number,
    spec: AnnotationSpec,
    select = true,
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const name = spec.name ?? newAnnotName();
    const ok = await annotationActions.createMany([{ pageIndex, spec: { ...spec, name } }], guard);
    if (ok && select) {
      const found = annotationsOn(pageIndex).find((a) => a.name === name);
      if (found) annotationStore.getState().select(placeOf(pageIndex, found));
    }
    return ok;
  },

  /** Create several annotations as one history entry, unselected. */
  createMany(
    items: { pageIndex: number; spec: AnnotationSpec }[],
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const author = authorFor(guard);
    return runEdit(
      annotates(
        items.map((item) => item.pageIndex),
        ...items.map((item) => item.spec.contents),
      ),
      'annotate',
      [items.map(({ pageIndex, spec }) => ({ pageIndex, spec: { author, ...spec } }))],
      guard,
    );
  },

  async update(
    pageIndex: number,
    index: number,
    patch: AnnotationPatch,
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const { translate, ...shown } = patch;
    const rect = annotationsOn(pageIndex).find((a) => a.index === index)?.rect;
    if (translate && rect) {
      const { dx, dy } = translate;
      shown.rect = {
        left: rect.left + dx,
        bottom: rect.bottom + dy,
        right: rect.right + dx,
        top: rect.top + dy,
      };
    }
    const { sourceGeneration: source } = documentStore.getState();
    const change = { source, pageIndex, index, shown };
    asked.setState(({ changes }) => ({ changes: [...changes, change] }));
    const made = commitTyped(() =>
      runEdit(
        annotates([pageIndex], patch.contents),
        'updateAnnotation',
        [pageIndex, index, patch],
        { ...guard, typing: true },
      ),
    );
    try {
      return await made;
    } finally {
      asked.setState(({ changes }) => ({ changes: changes.filter((other) => other !== change) }));
    }
  },

  async remove(pageIndex: number, index: number, guard: DocumentOpGuard = {}): Promise<boolean> {
    const ok = await runEdit(
      annotates([pageIndex], annotationsOn(pageIndex).find((a) => a.index === index)?.contents),
      'deleteAnnotation',
      [pageIndex, index],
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
    return commitTyped(() =>
      runEdit(annotates([pageIndex], contents), 'addReply', [pageIndex, index, contents, author], {
        ...guard,
        typing: true,
      }),
    );
  },
};

/** The user's annotation author; an AI run's edits say "AI" when none is set. */
function authorFor(guard: DocumentOpGuard): string {
  return annotationStore.getState().author || (guard.run ? 'AI' : '');
}

/** What selects this annotation. */
export const placeOf = (pageIndex: number, { index, name, object }: AnnotationInfo) => ({
  pageIndex,
  index,
  name,
  object,
});

/** Re-find the selected annotation after a document swap (indices may shift). */
function reconcileSelection(): void {
  const { selected } = annotationStore.getState();
  if (!selected || !documentStore.getState().doc) return;
  const { pageIndex, name } = selected;
  const list = annotationsOn(pageIndex);
  const named = name ? list.filter((a) => a.name === name) : [];
  const found = selected.object
    ? list.find((a) => a.object === selected.object)
    : named.length === 1
      ? named[0]
      : undefined;
  if (!found) annotationStore.getState().select(null);
  else if (!isAnnotation(selected, pageIndex, found))
    annotationStore.getState().select(placeOf(pageIndex, found));
}

documentStore.subscribe((state, prev) => {
  if (state.doc !== prev.doc) {
    if (!state.doc) annotationStore.getState().select(null);
    else reconcileSelection();
  }
});
