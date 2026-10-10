import { t } from 'i18next';
import { getPlatform, PDF_FILTER, type OpenedFile, type Platform } from '@/platform';
import { isPdfError } from '@/engine/errors';
import { createBlankDocument } from '@/engine/pdfium/create';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';

/**
 * Files at least this big get a "may be slow" notice: the whole file lives in the
 * PDFium heap (4 GB at most) next to the editor's copies.
 */
export const LARGE_FILE_BYTES = 200 * 1024 * 1024;

/** Ask the host (the GladOffice shell) to save the document or to open another file in a new tab. */
export function requestSave(saveAs = false): void {
  window.dispatchEvent(new CustomEvent('gladoffice-save-request', { detail: { saveAs } }));
}

export function requestOpen(): void {
  window.dispatchEvent(new CustomEvent('gladoffice-open-request'));
}

/**
 * Show `file` when nothing is open yet. A PDF made from an open document
 * (combined, converted, rendered from HTML) is handed to the user as a new
 * file instead: the editor shows one document, and the shell owns the tabs.
 */
export async function openFile(file: OpenedFile, password?: string): Promise<void> {
  const ui = useUiStore.getState();
  if (useDocumentStore.getState().doc && password === undefined) {
    const result = await getPlatform().saveAs(file.name, file.bytes, [PDF_FILTER]);
    if (result.ok) ui.toast('success', t('app.savedCopy', { name: result.name ?? file.name }));
    return;
  }
  if (password === undefined && file.bytes.length >= LARGE_FILE_BYTES) {
    ui.toast(
      'info',
      t('app.largeFile', { name: file.name, size: Math.round(file.bytes.length / 2 ** 20) }),
    );
  }
  try {
    await useDocumentStore.getState().openBytes(file, password);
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
    ui.showError(t('dialogs.error.title'), e instanceof Error ? e.message : String(e));
  }
}

let pendingNew: { host: Platform; document: object | null; task: Promise<boolean> } | null = null;

export function canCreateNewPdf(): boolean {
  try {
    return !!getPlatform().openNew && !useDocumentStore.getState().loading;
  } catch {
    return false;
  }
}

/** A new document belongs to the shell; creating it never mutates the source. */
export function newBlank(): Promise<boolean> {
  if (!canCreateNewPdf()) return Promise.resolve(false);
  const host = getPlatform();
  const document = useDocumentStore.getState().doc;
  if (pendingNew?.host === host && pendingNew.document === document) return pendingNew.task;
  const isCurrent = () =>
    getPlatform() === host &&
    useDocumentStore.getState().doc === document &&
    !useDocumentStore.getState().loading;
  const task = (async () => {
    try {
      const bytes = await createBlankDocument();
      return isCurrent() && (host.openNew?.({ name: t('app.untitled'), bytes }) ?? false);
    } catch (error) {
      if (isCurrent())
        useUiStore
          .getState()
          .showError(
            t('dialogs.error.title'),
            error instanceof Error ? error.message : String(error),
          );
      return false;
    }
  })().finally(() => {
    if (pendingNew?.task === task) pendingNew = null;
  });
  pendingNew = { host, document, task };
  return task;
}

const actions = {
  openFile,
  open: requestOpen,
  newBlank,
  save: () => requestSave(false),
  saveAs: () => requestSave(true),
};

/** File-level actions shared by the ribbon, the File menu and shortcuts. */
export function useFileActions() {
  return actions;
}
