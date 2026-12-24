// SPDX-License-Identifier: Apache-2.0
/**
 * What the Add files dialog, the thumbnails' "+" and drops run: convert everything
 * first behind a cancellable busy bar, then change the document once (Insert) or
 * open a new PDF (Create). docs/spec/editors.md, PDF ribbon and adding pages.
 */
import { showToast } from '@gladoffice/ui/toast-bus';
import { t } from '@/app/i18n.svelte';
import type { OpenedFile } from '@/platform';
import { documentAllows, documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { viewStore } from '@/app/stores/viewStore';
import { openGeneratedFile } from '@/app/hooks/fileActions';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { errorMessage } from '@/app/error-message';
import { buildPdf, insertPieces, preparePieces, type Piece } from './build';
import {
  addFiles,
  DEFAULT_OPTIONS,
  insertIndex,
  type AddFilesOptions,
  type Entry,
  type InsertPosition,
} from './model';

/** Convert under the busy bar, with Cancel and "Converting name (2 of 5)". */
async function prepare(
  entries: readonly Entry[],
  options: AddFilesOptions,
): Promise<Piece[] | null> {
  const ui = uiStore.getState();
  if (ui.busy) return null;
  const controller = new AbortController();
  ui.setBusy('addFiles');
  ui.setBusyCancel(() => controller.abort());
  const current = documentStore.getState().pages[viewStore.getState().currentPage];
  try {
    return await preparePieces(entries, options, {
      signal: controller.signal,
      ...(current ? { currentPage: { width: current.width, height: current.height } } : {}),
      onFile: (name, index, total) =>
        uiStore.getState().setBusyDetail(t('addFiles.converting', { name, index, total })),
    });
  } catch (error) {
    if (!controller.signal.aborted) ui.showError(t('dialogs.error.title'), errorMessage(error));
    return null;
  } finally {
    uiStore.getState().setBusy(null);
  }
}

function newName(entries: readonly Entry[]): string {
  const files = entries.filter((entry) => entry.type === 'file');
  const stem =
    files.length === 1 ? files[0]!.name.replace(/\.[^.]+$/, '') : t('addFiles.combinedName');
  return `${stem}.pdf`;
}

export const addFilesActions = {
  /** A new PDF made from the list; null when it failed (the error is shown) or was cancelled. */
  async build(
    entries: readonly Entry[],
    options: AddFilesOptions,
  ): Promise<{ name: string; bytes: Uint8Array } | null> {
    const pieces = await prepare(entries, options);
    if (!pieces) return null;
    try {
      return { name: newName(entries), bytes: await buildPdf(pieces) };
    } catch (error) {
      uiStore.getState().showError(t('dialogs.error.title'), errorMessage(error));
      return null;
    }
  },

  /** A new PDF from the list, in a new tab; the open document stays as it is. */
  async create(entries: readonly Entry[], options: AddFilesOptions): Promise<boolean> {
    const file = await addFilesActions.build(entries, options);
    return !!file && openGeneratedFile(file);
  },

  /** Files dropped on Home's PDF card: the new tab's document, with the default options. */
  async fromFiles(
    files: readonly OpenedFile[],
  ): Promise<{ name: string; bytes: Uint8Array } | null> {
    const { entries, skipped } = addFiles([], files);
    if (skipped.length) showToast(t('addFiles.skipped', { names: skipped.join(', ') }), 'error');
    return entries.length ? addFilesActions.build(entries, DEFAULT_OPTIONS) : null;
  },

  /** Add the list's pages to the open document at `position`, as one undoable edit. */
  async insert(
    entries: readonly Entry[],
    options: AddFilesOptions,
    position: InsertPosition,
  ): Promise<boolean> {
    if (!documentAllows('assemble')) {
      showToast(t('protect.alreadyEncrypted'), 'error');
      return false;
    }
    const pieces = await prepare(entries, options);
    if (!pieces) return false;
    const label = `insert: ${entries.map((entry) => (entry.type === 'file' ? entry.name : 'blank pages')).join(', ')}`;
    return runDocumentOp(label, async (doc) => {
      await insertPieces(doc, pieces, insertIndex(position, doc.pageCount));
    });
  },

  /** Files dropped between thumbnails: inserted there at once, with the default options. */
  async insertDropped(files: readonly OpenedFile[], position: InsertPosition): Promise<boolean> {
    const { entries, skipped } = addFiles([], files);
    if (skipped.length) showToast(t('addFiles.skipped', { names: skipped.join(', ') }), 'error');
    if (!entries.length) return false;
    return addFilesActions.insert(entries, DEFAULT_OPTIONS, position);
  },
};
