// SPDX-License-Identifier: Apache-2.0
/** Pages tab actions shared by the ribbon, the Pages pane context menu and dialogs. */
import { zipSync } from 'fflate';
import { showToast } from '@gladoffice/ui/toast-bus';
import { onPages } from '@/app/document/edits';
import { t } from '@/app/i18n.svelte';
import type { ActionMenuEntry } from '@/web-svelte/action-menu-entry';
import { A4 } from '@/engine/pdfium/create';
import {
  chunkRanges,
  clearCropBox,
  deletePages,
  cropPages,
  duplicatePages,
  extractPageRanges,
  extractPages,
  importFilePages,
  insertBlankPages,
  replacePages,
  rotatePages,
} from '@/engine/pdfium/pages';
import { notCopied, type NotCopied } from '@/engine/pdfium/not-copied';
import { movePages, reorderPages } from '@/engine/pdfdoc/reorder';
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
import { isEncrypted } from '@/engine/pdfium/security';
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

/** Turning, adding, deleting and moving pages is assembling; the rest changes the document. */
function sourceGuard(
  guard: SourcePageGuard,
  need: 'modify' | 'assemble' = 'assemble',
): DocumentOpGuard {
  const pageGuard = capturePageTool(guard, need);
  return {
    assertCurrent: () => {
      pageGuard();
      guard.assertCurrent?.();
    },
    onCommitted: guard.onCommitted,
    run: guard.run,
  };
}

const NOT_COPIED = {
  bookmarks: 'panels.bookmarks',
  'page labels': 'dialogs.extract.pageLabels',
  tags: 'dialogs.extract.tags',
  attachments: 'panels.attachments',
  'password protection': 'dialogs.protect.title',
} as const satisfies Record<NotCopied, string>;

/** Saves extracted pages, then names what of the document they came without. */
async function saveCopies(name: string, bytes: Uint8Array, left: NotCopied[]): Promise<boolean> {
  const filter = name.endsWith('.zip') ? { name: 'ZIP', extensions: ['zip'] } : PDF_FILTER;
  const { ok } = await getPlatform().saveAs(name, bytes, [filter]);
  if (ok && left.length) {
    const parts = left.map((part) => t(NOT_COPIED[part])).join(', ');
    showToast(t('dialogs.extract.notCopied', { parts }), 'info');
  }
  return ok;
}

export const pageActions = {
  rotate(indices: number[], quarterTurns: number, guard: SourcePageGuard = {}) {
    return runDocumentOp(
      `rotate: ${onPages(indices)}`,
      (doc) => rotatePages(doc, indices, quarterTurns),
      sourceGuard(guard),
    );
  },

  async delete(indices: number[], guard: SourcePageGuard = {}) {
    const ok = await runDocumentOp(
      `delete: ${onPages(indices)}`,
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
      `insert: ${onPages(Array.from({ length: count }, (_, i) => index + i))}`,
      (doc) => insertBlankPages(doc, index, count, size),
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
      `insert: from ${onPages([index])} on, ${picked.name}`,
      async (doc) => {
        await importFilePages(doc, picked.bytes, index, indices);
      },
      sourceGuard(guard),
    );
  },

  /** Replace Pages: `indices` give way to `sourceIndices` of `bytes` (all when omitted). */
  replace(
    indices: number[],
    bytes: Uint8Array,
    sourceIndices?: number[],
    guard: SourcePageGuard = {},
  ) {
    return runDocumentOp(
      `replace: ${onPages(indices)}`,
      (doc) => replacePages(doc, indices, bytes, sourceIndices),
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
      `crop: ${onPages(indices)}`,
      (doc) => cropPages(doc, indices, margins),
      sourceGuard(guard, 'modify'),
    );
  },

  /** Restore the full page (crop box = media box). */
  clearCrop(indices: number[], guard: SourcePageGuard = {}) {
    const label = `crop: ${onPages(indices)}`;
    return runDocumentOp(label, (doc) => clearCropBox(doc, indices), sourceGuard(guard, 'modify'));
  },

  duplicate(indices: number[], guard: SourcePageGuard = {}) {
    if (!indices.length) return Promise.resolve(false);
    return runDocumentOp(
      `duplicate: ${onPages(indices)}`,
      async (doc) => {
        await duplicatePages(doc, indices);
      },
      sourceGuard(guard),
    );
  },

  async reorder(order: number[], guard: SourcePageGuard = {}) {
    const { doc } = documentStore.getState();
    const label = `reorder: now ${onPages(order)}`;
    const ok = await (doc && isEncrypted(doc)
      ? runDocumentOp(label, (copy) => movePages(copy, order), {
          ...sourceGuard(guard),
          keep: () => order.some((from, to) => from !== to),
        })
      : runBytesOp(label, (bytes) => reorderPages(bytes, order), sourceGuard(guard)));
    if (ok) viewStore.getState().setSelectedPages([]);
    return ok;
  },

  /** Reverse the entire document through the identity-preserving page-tree operation. */
  reverse(guard: SourcePageGuard = {}) {
    return pageActions.reorder(allPages().reverse(), guard);
  },

  scaleToPaper(size: PaperSize, guard: SourcePageGuard = {}) {
    return runDocumentOp(
      'page size: every page',
      (doc) => scalePagesToPaper(doc, size),
      sourceGuard(guard, 'modify'),
    );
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
    let left: NotCopied[] = [];
    if (!separate) {
      const bytes = await readDocument('extract', (doc) => {
        left = notCopied(doc);
        return extractPages(doc, indices);
      });
      if (!bytes || !source.isCurrent()) return false;
      return saveCopies(`${name}-pages.pdf`, bytes, left);
    }
    const files = await readDocument('extract', async (doc) => {
      left = notCopied(doc);
      const parts = await extractPageRanges(
        doc,
        indices.map((i) => [i]),
      );
      return Object.fromEntries(indices.map((i, k) => [`${name}-page-${i + 1}.pdf`, parts[k]!]));
    });
    if (!files || !source.isCurrent()) return false;
    const zip = zipSync(files, { level: 0 });
    return saveCopies(`${name}-pages.zip`, zip, left);
  },

  async split(mode: { every: number } | { ranges: number[][] }) {
    const source = captureCopySource();
    if (!source) return false;
    const { name } = source;
    let left: NotCopied[] = [];
    const files = await readDocument('split', async (doc) => {
      left = notCopied(doc);
      const ranges = 'every' in mode ? chunkRanges(doc.pageCount, mode.every) : mode.ranges;
      // Use the captured, authorized live document rather than reopening encrypted
      // snapshot bytes without their password. Source security remains untouched.
      const parts = await extractPageRanges(doc, ranges);
      return Object.fromEntries(
        ranges.map((range, k) => [`${name}-${range[0]! + 1}-${range.at(-1)! + 1}.pdf`, parts[k]!]),
      );
    });
    if (!files || !source.isCurrent()) return false;
    const zip = zipSync(files, { level: 0 });
    return saveCopies(`${name}-split.zip`, zip, left);
  },
};
