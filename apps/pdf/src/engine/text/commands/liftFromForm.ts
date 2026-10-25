// SPDX-License-Identifier: Apache-2.0
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { Page } from '@/engine/text/model/Page';
import type { TextRun } from '@/engine/text/model/TextRun';

// Text inside a form XObject is edited as page-level text. PDFium can take an
// object out of a form but has no call to put one back, so an edit that removed
// form children could neither be undone exactly nor tell later edits where each
// object lived (a page object "removed" from the form stayed on the page and
// drew the old text under the new). Lifting the run's objects to the page first,
// with the forms' transforms applied, draws the same thing and leaves one kind
// of object to edit, move, remove and restore.

interface FormModule {
  FPDFFormObj_CountObjects?: (form: number) => number;
  FPDFFormObj_GetObject?: (form: number, i: number) => number;
  FPDFFormObj_RemoveObject?: (form: number, obj: number) => boolean;
  FPDFPage_InsertObjectAtIndex?: (page: number, obj: number, index: number) => boolean;
}

type Matrix = [number, number, number, number, number, number];
const FPDF_PAGEOBJ_FORM = 5;

function readMatrix(m: WrappedPdfiumModule, obj: number): Matrix | null {
  const buf = m.pdfium.wasmExports.malloc(24);
  try {
    if (!m.FPDFPageObj_GetMatrix(obj, buf)) return null;
    return [0, 4, 8, 12, 16, 20].map((o) => m.pdfium.getValue(buf + o, 'float')) as Matrix;
  } finally {
    m.pdfium.wasmExports.free(buf);
  }
}

/** `outer ∘ inner`: inner applied first. */
function compose(outer: Matrix, inner: Matrix): Matrix {
  const [a, b, c, d, e, f] = outer;
  const [A, B, C, D, E, F] = inner;
  return [
    a * A + c * B,
    b * A + d * B,
    a * C + c * D,
    b * C + d * D,
    a * E + c * F + e,
    b * E + d * F + f,
  ];
}

/** Form-space → page-space transform of `form`, and the page index of its top-level ancestor. */
function locateForm(
  m: WrappedPdfiumModule,
  pagePtr: number,
  form: number,
): { toPage: Matrix; topIndex: number } | null {
  const fm = m as unknown as FormModule;
  const search = (container: number, toPage: Matrix, depth: number): Matrix | null => {
    const n = fm.FPDFFormObj_CountObjects?.(container) ?? 0;
    for (let i = 0; i < n; i++) {
      const child = fm.FPDFFormObj_GetObject?.(container, i) ?? 0;
      if (!child || m.FPDFPageObj_GetType(child) !== FPDF_PAGEOBJ_FORM) continue;
      const own = readMatrix(m, child);
      if (!own) continue;
      const t = compose(toPage, own);
      if (child === form) return t;
      if (depth < 4) {
        const found = search(child, t, depth + 1);
        if (found) return found;
      }
    }
    return null;
  };
  for (let i = 0, n = m.FPDFPage_CountObjects(pagePtr); i < n; i++) {
    const obj = m.FPDFPage_GetObject(pagePtr, i);
    if (!obj || m.FPDFPageObj_GetType(obj) !== FPDF_PAGEOBJ_FORM) continue;
    const own = readMatrix(m, obj);
    if (!own) continue;
    if (obj === form) return { toPage: own, topIndex: i };
    const found = search(obj, own, 1);
    if (found) return { toPage: found, topIndex: i };
  }
  return null;
}

/**
 * Move every object of `run` that lives in a form XObject onto the page, placed
 * right after the form it came from, and clear the run's container bookkeeping.
 * Returns false (and changes nothing) when a form cannot be located.
 */
export function liftRunOutOfForms(m: WrappedPdfiumModule, page: Page, run: TextRun): boolean {
  const fm = m as unknown as FormModule;
  const owned = new Map<number, number>(); // ptr -> container
  const add = (ptr: number, container: number) => {
    if (ptr && container && !owned.has(ptr)) owned.set(ptr, container);
  };
  for (const p of run.mergedFromPtrs) add(p, run.containerPtr);
  add(run.pdfiumObjPtr, run.containerPtr);
  run.paragraphMemberPtrs.forEach((p, i) =>
    add(p, run.paragraphMemberContainers[i] ?? run.containerPtr),
  );
  run.paragraphLeafPtrs.forEach((p, i) =>
    add(p, run.paragraphLeafContainers[i] ?? run.containerPtr),
  );
  for (const slot of run.paragraphLineSlots)
    for (const p of slot.mergedFromPtrs) add(p, slot.containerPtr);
  if (owned.size === 0) return true;
  if (!fm.FPDFFormObj_RemoveObject || !fm.FPDFPage_InsertObjectAtIndex) return false;

  const forms = new Map<number, { toPage: Matrix; topIndex: number }>();
  for (const container of new Set(owned.values())) {
    const where = locateForm(m, page.pagePtr, container);
    if (!where) return false;
    forms.set(container, where);
  }
  // Keep the run's own order: insert after the form, one after another.
  const inserted = new Map<number, number>(); // top index -> objects placed after it
  for (const [ptr, container] of owned) {
    const { toPage, topIndex } = forms.get(container)!;
    if (!fm.FPDFFormObj_RemoveObject(container, ptr)) continue;
    m.FPDFPageObj_Transform(ptr, ...toPage);
    const after = inserted.get(topIndex) ?? 0;
    if (!fm.FPDFPage_InsertObjectAtIndex(page.pagePtr, ptr, topIndex + 1 + after))
      m.FPDFPage_InsertObject(page.pagePtr, ptr);
    inserted.set(topIndex, after + 1);
  }
  run.containerPtr = 0;
  run.topLevelContainerPtr = 0;
  run.paragraphMemberContainers = run.paragraphMemberContainers.map(() => 0);
  run.paragraphLeafContainers = run.paragraphLeafContainers.map(() => 0);
  for (const slot of run.paragraphLineSlots) slot.containerPtr = 0;
  page.markNeedsGenerate();
  return true;
}
