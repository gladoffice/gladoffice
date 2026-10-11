// SPDX-License-Identifier: Apache-2.0
/** Page Layout actions shared by the ribbon, the Pages pane context menu and dialogs. */
import { zipSync } from 'fflate';
import { A4 } from '@/engine/pdfium/create';
import {
  chunkRanges,
  deletePages,
  extractPages,
  importPages,
  insertBlankPage,
  rotatePages,
} from '@/engine/pdfium/pages';
import { reorderPages } from '@/engine/pdfdoc/reorder';
import { scalePagesToPaper, type PaperSize } from '@/engine/pdfdoc/page-tools-size';
import {
  capturePageTool,
  openPageToolResult,
  type PageToolGuard,
} from '@/app/pages/page-tools-actions';
import { createNup } from '@/engine/pdfdoc/page-tools-nup';
import type { NupOptions } from '@/engine/pdfdoc/page-tools-layout';
import { createGridSplit, type GridCount } from '@/engine/pdfdoc/page-tools-grid';
import { getPlatform, PDF_FILTER, type OpenedFile } from '@/platform';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { readDocument, runBytesOp, runDocumentOp, type DocumentOpGuard } from './runDocumentOp';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';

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

/** Exported page copies require copy permission, without modifying the source. */
function captureCopySource() {
  const state = useDocumentStore.getState();
  const doc = state.doc;
  if (!doc || doc.isDisposed || state.loading) return null;
  const isCurrent = () => {
    const current = useDocumentStore.getState();
    return (
      current.doc === doc &&
      current.sourceGeneration === state.sourceGeneration &&
      !current.loading &&
      !doc.isDisposed &&
      current.revision === state.revision &&
      current.pageRevisions === state.pageRevisions &&
      (isOwnerUnlocked(doc) || readPermissions(doc).copy)
    );
  };
  return isCurrent() ? { name: baseName(), isCurrent } : null;
}

type SourcePageGuard = PageToolGuard & DocumentOpGuard;

function sourceGuard(guard: SourcePageGuard): DocumentOpGuard {
  const pageGuard = capturePageTool(guard);
  return {
    assertCurrent: () => {
      pageGuard();
      guard.assertCurrent?.();
    },
    onCommitted: guard.onCommitted,
    run: guard.run,
  };
}

export const pageActions = {
  rotate(indices: number[], quarterTurns: number, guard: SourcePageGuard = {}) {
    return runDocumentOp(
      'rotate',
      (doc) => rotatePages(doc, indices, quarterTurns),
      sourceGuard(guard),
    );
  },

  async delete(indices: number[], guard: SourcePageGuard = {}) {
    const ok = await runDocumentOp(
      'delete',
      (doc) => deletePages(doc, indices),
      sourceGuard(guard),
    );
    if (ok) useViewStore.getState().setSelectedPages([]);
    return ok;
  },

  insertBlank(
    index: number,
    count = 1,
    size: { width: number; height: number } = A4,
    guard: SourcePageGuard = {},
  ) {
    return runDocumentOp(
      'insert',
      (doc) => {
        for (let k = 0; k < count; k++) insertBlankPage(doc, index + k, size);
      },
      sourceGuard(guard),
    );
  },

  async insertFromFile(index: number, file?: OpenedFile, indices?: number[]) {
    const picked = file ?? (await getPlatform().openFiles({ filters: [PDF_FILTER] }))[0];
    if (!picked) return false;
    return runDocumentOp('insert', async (doc) => {
      await importPages(doc, picked.bytes, index, indices);
    });
  },

  duplicate(indices: number[], guard: SourcePageGuard = {}) {
    return runDocumentOp(
      'duplicate',
      async (doc) => {
        // Insert copies right after the last selected page, keeping their order.
        const sorted = [...indices].sort((a, b) => a - b);
        await importPages(doc, doc, sorted[sorted.length - 1]! + 1, sorted);
      },
      sourceGuard(guard),
    );
  },

  async reorder(order: number[], guard: SourcePageGuard = {}) {
    const ok = await runBytesOp(
      'reorder',
      (bytes) => reorderPages(bytes, order),
      sourceGuard(guard),
    );
    if (ok) useViewStore.getState().setSelectedPages([]);
    return ok;
  },

  /** Reverse the entire document through the identity-preserving page-tree operation. */
  reverse(guard: SourcePageGuard = {}) {
    return pageActions.reorder(allPages().reverse(), guard);
  },

  scaleToPaper(size: PaperSize, guard: SourcePageGuard = {}) {
    return runDocumentOp('pageSize', (doc) => scalePagesToPaper(doc, size), sourceGuard(guard));
  },

  nup(options: NupOptions, guard: PageToolGuard = {}) {
    return openPageToolResult(
      'nup',
      'nup',
      (bytes, password, signal) => createNup(bytes, options, password, signal),
      guard,
    );
  },

  splitGrid(count: GridCount, guard: PageToolGuard = {}) {
    return openPageToolResult(
      'splitGrid',
      'grid',
      (bytes, password, signal) => createGridSplit(bytes, count, password, signal),
      guard,
    );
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
    const source = captureCopySource();
    if (!source) return false;
    const { name } = source;
    if (!separate) {
      const bytes = await readDocument('extract', (doc) => extractPages(doc, indices));
      if (!bytes || !source.isCurrent()) return false;
      return (await getPlatform().saveAs(`${name}-pages.pdf`, bytes, [PDF_FILTER])).ok;
    }
    const files = await readDocument('extract', async (doc) => {
      const out: Record<string, Uint8Array> = {};
      for (const i of indices) out[`${name}-page-${i + 1}.pdf`] = await extractPages(doc, [i]);
      return out;
    });
    if (!files || !source.isCurrent()) return false;
    const zip = zipSync(files, { level: 0 });
    return (
      await getPlatform().saveAs(`${name}-pages.zip`, zip, [{ name: 'ZIP', extensions: ['zip'] }])
    ).ok;
  },

  async split(mode: { every: number } | { ranges: number[][] }) {
    const source = captureCopySource();
    if (!source) return false;
    const { name } = source;
    const files = await readDocument('split', async (doc) => {
      const ranges = 'every' in mode ? chunkRanges(doc.pageCount, mode.every) : mode.ranges;
      const out: Record<string, Uint8Array> = {};
      // Use the captured, authorized live document rather than reopening encrypted
      // snapshot bytes without their password. Source security remains untouched.
      for (const range of ranges) {
        out[`${name}-${range[0]! + 1}-${range[range.length - 1]! + 1}.pdf`] = await extractPages(
          doc,
          range,
        );
      }
      return out;
    });
    if (!files || !source.isCurrent()) return false;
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
    // The open document, already unlocked with its password, takes the other files' pages.
    return runDocumentOp('combine', async (doc) => {
      for (const file of picked) await importPages(doc, file.bytes, doc.pageCount);
    });
  },
};
