/** Page Layout actions shared by the ribbon, the Pages pane context menu and dialogs. */
import { zipSync } from 'fflate';
import { A4 } from '@/engine/pdfium/create';
import {
  chunkRanges,
  deletePages,
  extractPages,
  importPages,
  insertBlankPage,
  mergeDocuments,
  rotatePages,
  splitByRanges,
} from '@/engine/pdfium/pages';
import { reorderPages } from '@/engine/pdfdoc/reorder';
import { getPlatform, PDF_FILTER, type OpenedFile } from '@/platform';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { readDocument, runBytesOp, runDocumentOp } from './runDocumentOp';

/** The pages an operation applies to: the explicit selection, else the current page. */
export function targetPages(): number[] {
  const { selectedPages, currentPage } = useViewStore.getState();
  return selectedPages.length ? selectedPages : [currentPage];
}

export function allPages(): number[] {
  return useDocumentStore.getState().pages.map((p) => p.index);
}

function baseName(): string {
  return (useDocumentStore.getState().file?.name ?? 'document.pdf').replace(/\.pdf$/i, '');
}

export const pageActions = {
  rotate(indices: number[], quarterTurns: number) {
    return runDocumentOp('rotate', (doc) => rotatePages(doc, indices, quarterTurns));
  },

  async delete(indices: number[]) {
    const ok = await runDocumentOp('delete', (doc) => deletePages(doc, indices));
    if (ok) useViewStore.getState().setSelectedPages([]);
    return ok;
  },

  insertBlank(index: number, count = 1, size: { width: number; height: number } = A4) {
    return runDocumentOp('insert', (doc) => {
      for (let k = 0; k < count; k++) insertBlankPage(doc, index + k, size);
    });
  },

  async insertFromFile(index: number, file?: OpenedFile, indices?: number[]) {
    const picked = file ?? (await getPlatform().openFiles({ filters: [PDF_FILTER] }))[0];
    if (!picked) return false;
    return runDocumentOp('insert', async (doc) => {
      await importPages(doc, picked.bytes, index, indices);
    });
  },

  duplicate(indices: number[]) {
    return runDocumentOp('duplicate', async (doc) => {
      // Insert copies right after the last selected page, keeping their order.
      const sorted = [...indices].sort((a, b) => a - b);
      await importPages(doc, doc, sorted[sorted.length - 1]! + 1, sorted);
    });
  },

  async reorder(order: number[]) {
    const ok = await runBytesOp('reorder', (bytes) => reorderPages(bytes, order));
    if (ok) useViewStore.getState().setSelectedPages([]);
    return ok;
  },

  /** Move the selected pages so they start at `dropIndex` (index in the current order). */
  moveTo(indices: number[], dropIndex: number) {
    const total = allPages().length;
    const moving = [...new Set(indices)].sort((a, b) => a - b);
    const rest = Array.from({ length: total }, (_, i) => i).filter((i) => !moving.includes(i));
    const before = rest.filter((i) => i < dropIndex).length;
    const order = [...rest.slice(0, before), ...moving, ...rest.slice(before)];
    return pageActions.reorder(order);
  },

  /** Save selected pages as a new PDF (or one file per page inside a ZIP). */
  async extract(indices: number[], separate = false) {
    const name = baseName();
    if (!separate) {
      const bytes = await readDocument('extract', (doc) => extractPages(doc, indices));
      if (!bytes) return false;
      return (await getPlatform().saveAs(`${name}-pages.pdf`, bytes, [PDF_FILTER])).ok;
    }
    const files = await readDocument('extract', async (doc) => {
      const out: Record<string, Uint8Array> = {};
      for (const i of indices) out[`${name}-page-${i + 1}.pdf`] = await extractPages(doc, [i]);
      return out;
    });
    if (!files) return false;
    const zip = zipSync(files, { level: 0 });
    return (
      await getPlatform().saveAs(`${name}-pages.zip`, zip, [{ name: 'ZIP', extensions: ['zip'] }])
    ).ok;
  },

  async split(mode: { every: number } | { ranges: number[][] }) {
    const bytes = await currentDocumentBytes();
    if (!bytes) return false;
    const total = allPages().length;
    const ranges = 'every' in mode ? chunkRanges(total, mode.every) : mode.ranges;
    const parts = await splitByRanges(bytes, ranges);
    const name = baseName();
    const files: Record<string, Uint8Array> = {};
    parts.forEach((part, k) => {
      const r = ranges[k]!;
      files[`${name}-${r[0]! + 1}-${r[r.length - 1]! + 1}.pdf`] = part;
    });
    const zip = zipSync(files, { level: 0 });
    return (
      await getPlatform().saveAs(`${name}-split.zip`, zip, [{ name: 'ZIP', extensions: ['zip'] }])
    ).ok;
  },

  /** Append other PDFs to the current document. */
  async combine(files?: OpenedFile[]) {
    const picked =
      files ?? (await getPlatform().openFiles({ filters: [PDF_FILTER], multiple: true }));
    if (!picked.length) return false;
    return runBytesOp('combine', (bytes) => mergeDocuments([bytes, ...picked.map((f) => f.bytes)]));
  },
};
