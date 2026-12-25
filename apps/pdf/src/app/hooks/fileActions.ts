// SPDX-License-Identifier: Apache-2.0
import { showToast } from '@gladoffice/ui/toast-bus';
import { t } from '@/app/i18n.svelte';
import { getPlatform, type OpenedFile } from '@/platform';
import { isPdfError } from '@/engine/errors';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { errorMessage } from '@/app/error-message';

/**
 * Files at least this big get a "may be slow" notice: the whole file lives in the
 * PDFium heap (4 GB at most) next to the editor's copies.
 */
export const LARGE_FILE_BYTES = 200 * 1024 * 1024;
/** On a phone or tablet: an operation takes six times the file, and a tab there has less memory. */
const LARGE_FILE_BYTES_TOUCH = 100 * 1024 * 1024;
const largeFileBytes = () =>
  globalThis.matchMedia?.('(pointer: coarse) and (hover: none)').matches
    ? LARGE_FILE_BYTES_TOUCH
    : LARGE_FILE_BYTES;

/** Ask the host (the GladOffice shell) to save the document or to open another file in a new tab. */
function requestSave(saveAs = false): void {
  window.dispatchEvent(new CustomEvent('gladoffice-save-request', { detail: { saveAs } }));
}

export function requestOpen(): void {
  window.dispatchEvent(new CustomEvent('gladoffice-open-request'));
}

/** Load the host's source file, including a retry after its password prompt. */
export async function openFile(file: OpenedFile, password?: string): Promise<void> {
  const ui = uiStore.getState();
  if (password === undefined && file.bytes.length >= largeFileBytes()) {
    showToast(
      t('app.largeFile', { name: file.name, size: Math.round(file.bytes.length / 2 ** 20) }),
      'info',
    );
  }
  try {
    await documentStore.getState().openBytes(file, password);
    ui.setPasswordPrompt(null);
  } catch (e) {
    if (isPdfError(e, 'NEEDS_PASSWORD') || isPdfError(e, 'WRONG_PASSWORD')) {
      ui.setPasswordPrompt({ file, wrong: e.code === 'WRONG_PASSWORD' });
      return;
    }
    if (isPdfError(e, 'INVALID_FILE')) {
      ui.showError(t('dialogs.error.title'), t('dialogs.error.invalidFile', { name: file.name }));
      return;
    }
    if (isPdfError(e, 'UNSUPPORTED_SECURITY')) {
      ui.showError(
        t('dialogs.error.title'),
        t('dialogs.error.unsupportedSecurity', { name: file.name }),
      );
      return;
    }
    // A failed wasm malloc, or the browser refusing a big ArrayBuffer.
    if (isPdfError(e, 'OUT_OF_MEMORY') || e instanceof RangeError) {
      ui.showError(t('dialogs.error.title'), t('dialogs.error.outOfMemory', { name: file.name }));
      return;
    }
    ui.showError(t('dialogs.error.title'), errorMessage(e));
  }
}

/** Generated PDFs always belong to a new shell tab, even if the source could not open. */
export function openGeneratedFile(file: OpenedFile): boolean {
  return getPlatform().openNew?.(file) ?? false;
}

export function canCreateNewPdf(): boolean {
  try {
    return !!getPlatform().newDocument && !documentStore.getState().loading;
  } catch {
    return false;
  }
}

/** A new document belongs to the shell; creating it never mutates the source. */
export function newBlank(): Promise<boolean> {
  return Promise.resolve(canCreateNewPdf() && getPlatform().newDocument!());
}

const actions = {
  openFile,
  openGeneratedFile,
  open: requestOpen,
  newBlank,
  save: () => requestSave(false),
  saveAs: () => requestSave(true),
};

/** File-level actions shared by the ribbon, the File menu and shortcuts. */
export function fileActions() {
  return actions;
}
