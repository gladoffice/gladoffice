// SPDX-License-Identifier: Apache-2.0
/** Pages tab actions shared by the ribbon, the Pages pane context menu and dialogs. */
import { zipSync } from 'fflate';
import { t } from '@/app/i18n.svelte';
import type { ActionMenuEntry } from '@/web-svelte/action-menu-entry';
import { A4 } from '@/engine/pdfium/create';
import {
  chunkRanges,
  clearCropBox,
  deletePages,
  getPageBoxes,
  extractPages,
  importPages,
  insertBlankPage,
  rotatePages,
  setCropBox,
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
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { captureCopySource } from './exportActions';
import { readDocument, runBytesOp, runDocumentOp, type DocumentOpGuard } from './runDocumentOp';

/** The pages an operation applies to: the explicit selection, else the current page. */
export function targetPages(): number[] {
  const { selectedPages, currentPage } = viewStore.getState();
  return selectedPages.length ? selectedPages : [currentPage];
}

function allPages(): number[] {
  return documentStore.getState().pages.map((p) => p.index);
}

/** The Rotate menu, shared by Home and Pages. */
export function rotateEntries(): ActionMenuEntry[] {
  return [
    {
      label: t('layout.menu.rotateRight'),
      command: 'ribbon-menu.rotateRight',
      onSelect: () => void pageActions.rotate(targetPages(), 1),
      testId: 'rotate-right',
    },
    {
      label: t('layout.menu.rotateLeft'),
      command: 'ribbon-menu.rotateLeft',
      onSelect: () => void pageActions.rotate(targetPages(), -1),
    },
    {
      label: t('layout.menu.rotate180'),
      command: 'ribbon-menu.rotate180',
      onSelect: () => void pageActions.rotate(targetPages(), 2),
    },
    'separator',
    {
      label: t('layout.menu.rotateAllRight'),
      command: 'ribbon-menu.rotateAllRight',
      onSelect: () => void pageActions.rotate(allPages(), 1),
    },
    {
      label: t('layout.menu.rotateAllLeft'),
      command: 'ribbon-menu.rotateAllLeft',
      onSelect: () => void pageActions.rotate(allPages(), -1),
    },
  ];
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
    if (ok) viewStore.getState().setSelectedPages([]);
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

  async insertFromFile(
    index: number,
    file?: OpenedFile,
    indices?: number[],
    guard: SourcePageGuard = {},
  ) {
    const picked = file ?? (await getPlatform().openFiles({ filters: [PDF_FILTER] }))[0];
    if (!picked) return false;
    return runDocumentOp(
      'insert',
      async (doc) => {
        await importPages(doc, picked.bytes, index, indices);
      },
      sourceGuard(guard),
    );
  },

  /** Crop pages by margins in points, measured on the page as displayed. */
  crop(
    indices: number[],
    margins: { top: number; right: number; bottom: number; left: number },
    guard: SourcePageGuard = {},
  ) {
    return runDocumentOp(
      'crop',
      (doc) => {
        for (const i of indices) {
          const { crop } = getPageBoxes(doc, i);
          // Margins are relative to the page as displayed; PDFium rotates for us.
          const rot = doc.pageInfo(i).rotation;
          const ins = [margins.top, margins.right, margins.bottom, margins.left];
          // Rotate the (top,right,bottom,left) tuple back into user space.
          const [top, right, bottom, left] = [
            ins[(0 + rot) % 4]!,
            ins[(1 + rot) % 4]!,
            ins[(2 + rot) % 4]!,
            ins[(3 + rot) % 4]!,
          ];
          setCropBox(doc, [i], {
            left: crop.left + left,
            bottom: crop.bottom + bottom,
            right: crop.right - right,
            top: crop.top - top,
          });
        }
      },
      sourceGuard(guard),
    );
  },

  /** Restore the full page (crop box = media box). */
  clearCrop(indices: number[], guard: SourcePageGuard = {}) {
    return runDocumentOp('crop', (doc) => clearCropBox(doc, indices), sourceGuard(guard));
  },

  duplicate(indices: number[], guard: SourcePageGuard = {}) {
    if (!indices.length) return Promise.resolve(false);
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
    if (ok) viewStore.getState().setSelectedPages([]);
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
};
