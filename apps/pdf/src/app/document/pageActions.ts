// SPDX-License-Identifier: Apache-2.0
/** Pages tab actions shared by the ribbon, the Pages pane context menu and dialogs. */
import { showToast } from '@gladoffice/ui/toast-bus';
import { onPages } from '@/app/document/edits';
import { t } from '@/app/i18n.svelte';
import type { ActionMenuEntry } from '@/web-svelte/action-menu-entry';
import { A4 } from '@/engine/pdfium/create';
import type { PdfDocument } from '@/engine/pdfium/document';
import { chunkRanges, copiesLoseFields, insertBlankPages } from '@/engine/pdfium/pages';
import { notCopied, type NotCopied } from '@/engine/pdfium/not-copied';
import type { PaperSize } from '@/engine/pdfdoc/page-tools-size';
import {
  capturePageTool,
  openPageToolResult,
  type PageToolGuard,
} from '@/app/pages/page-tools-actions';
import type { NupOptions } from '@/engine/pdfdoc/page-tools-layout';
import type { GridCount } from '@/engine/pdfdoc/page-tools-grid';
import { getPlatform, PDF_FILTER, type OpenedFile } from '@/platform';
import { isEncrypted } from '@/engine/pdfium/security';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { captureCopySource } from './exportActions';
import {
  DocumentOpCancelled,
  readDocument,
  runDocumentOp,
  runNamedOp,
  type DocumentOpGuard,
} from './runDocumentOp';
import type { OperationArgs } from './operations';
import { runOperation } from './workerOperation';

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
    ...guard,
    assertCurrent: () => {
      pageGuard();
      guard.assertCurrent?.();
    },
  };
}

const NOT_COPIED = {
  bookmarks: 'panels.bookmarks',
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

/** `extract` of `operations.ts` for a reader of the document (`readDocument`). */
export const extractRanges = (
  doc: PdfDocument,
  bytes: Uint8Array,
  ranges: number[][],
  names?: string[],
) =>
  runOperation('extract', bytes, documentStore.getState().password, [ranges, names], () => {
    if (doc.isDisposed) throw new DocumentOpCancelled();
  });

/** Saves the pages of `ranges`: a file of each in a ZIP where `nameOf` names them, else one PDF. */
async function saveRanges(
  label: 'extract' | 'split',
  suffix: string,
  ranges: (doc: PdfDocument) => number[][],
  nameOf?: (range: number[]) => string,
): Promise<boolean> {
  const source = await captureCopySource();
  if (!source) return false;
  const { name } = source;
  let left: NotCopied[] = [];
  const bytes = await readDocument(label, (doc, before) => {
    left = notCopied(doc);
    const parts = ranges(doc);
    const names = nameOf && parts.map((range) => `${name}-${nameOf(range)}.pdf`);
    return extractRanges(doc, before, parts, names);
  });
  if (!bytes || !source.isCurrent()) return false;
  return saveCopies(`${name}-${suffix}`, bytes, left);
}

export const pageActions = {
  rotate(indices: number[], quarterTurns: number, guard: SourcePageGuard = {}) {
    return runNamedOp('rotate', [indices, quarterTurns], onPages(indices), sourceGuard(guard));
  },

  async delete(indices: number[], guard: SourcePageGuard = {}) {
    const ok = await runNamedOp('delete', [indices], onPages(indices), sourceGuard(guard));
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
    const { name, bytes } = picked;
    const piece = { type: 'pdf' as const, name, bytes, ...(indices ? { indices } : {}) };
    const place = `from ${onPages([index])} on, ${name}`;
    return runNamedOp('insert', [[piece], index], place, sourceGuard(guard));
  },

  /** Replace Pages: `indices` give way to `sourceIndices` of `bytes` (all when omitted). */
  replace(
    indices: number[],
    bytes: Uint8Array,
    sourceIndices?: number[],
    guard: SourcePageGuard = {},
  ) {
    const args: OperationArgs<'replace'> = [indices, bytes, sourceIndices];
    return runNamedOp('replace', args, onPages(indices), sourceGuard(guard));
  },

  /** Crop pages by margins in points, measured on the page as displayed. */
  crop(
    indices: number[],
    margins: { top: number; right: number; bottom: number; left: number },
    guard: SourcePageGuard = {},
  ) {
    return runNamedOp('crop', [indices, margins], onPages(indices), sourceGuard(guard, 'modify'));
  },

  /** Restore the full page (crop box = media box). */
  clearCrop(indices: number[], guard: SourcePageGuard = {}) {
    return runNamedOp('crop', [indices, null], onPages(indices), sourceGuard(guard, 'modify'));
  },

  async duplicate(indices: number[], guard: SourcePageGuard = {}) {
    if (!indices.length) return false;
    const { doc } = documentStore.getState();
    const isFixed = !!doc && copiesLoseFields(doc, indices);
    const ok = await runNamedOp('duplicate', [indices], onPages(indices), sourceGuard(guard));
    if (ok && isFixed) showToast(t('pageTools.formsHint'), 'info');
    return ok;
  },

  async reorder(order: number[], guard: SourcePageGuard = {}) {
    const { doc } = documentStore.getState();
    const encrypted = !!doc && isEncrypted(doc);
    const place = `now ${onPages(order)}`;
    const ok = await runNamedOp('reorder', [order, encrypted], place, sourceGuard(guard));
    if (ok) viewStore.getState().setSelectedPages([]);
    return ok;
  },

  /** Reverse the entire document through the identity-preserving page-tree operation. */
  reverse(guard: SourcePageGuard = {}) {
    return pageActions.reorder(allPages().reverse(), guard);
  },

  scaleToPaper(size: PaperSize, guard: SourcePageGuard = {}) {
    return runNamedOp('pageSize', [size], 'every page', sourceGuard(guard, 'modify'));
  },

  nup(options: NupOptions, guard: PageToolGuard = {}) {
    return openPageToolResult('nup', 'nup', [options], guard);
  },

  splitGrid(count: GridCount, guard: PageToolGuard = {}) {
    return openPageToolResult('splitGrid', 'grid', [count], guard);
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
  extract(indices: number[], separate = false) {
    if (!separate) return saveRanges('extract', 'pages.pdf', () => [indices]);
    const single = () => indices.map((i) => [i]);
    return saveRanges('extract', 'pages.zip', single, ([i]) => `page-${i! + 1}`);
  },

  split(mode: { every: number } | { ranges: number[][] }) {
    return saveRanges(
      'split',
      'split.zip',
      (doc) => ('every' in mode ? chunkRanges(doc.pageCount, mode.every) : mode.ranges),
      (range) => `${range[0]! + 1}-${range.at(-1)! + 1}`,
    );
  },
};
