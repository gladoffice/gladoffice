import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { getPlatform, PDF_FILTER, type OpenedFile, type RecentFile } from '@/platform';
import { isPdfError } from '@/engine/errors';
import { createBlankDocument } from '@/engine/pdfium/create';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { activateTab, closeActiveTab, dirtyTabIds, findTabFor, openInNewTab } from '@/app/document/tabs';

/**
 * Files at least this big get a "may be slow" notice: the whole file lives in the
 * PDFium heap (shared by all tabs, 4 GB at most) next to the editor's copies.
 */
export const LARGE_FILE_BYTES = 200 * 1024 * 1024;

/** File-level actions shared by the ribbon, the File menu, shortcuts and drag-and-drop. */
export function useFileActions() {
  const { t } = useTranslation();

  const currentBytes = useCallback((): Promise<Uint8Array | null> => currentDocumentBytes(), []);

  const writeTo = useCallback(async (file: OpenedFile, bytes: Uint8Array, forceDialog: boolean) => {
    const st = useDocumentStore.getState();
    const doc = st.doc;
    const result =
      forceDialog || (!file.handle && !file.path)
        ? await getPlatform().saveAs(file.name, bytes, [PDF_FILTER])
        : await getPlatform().save(file, bytes);
    if (!result.ok) return false;
    // The file is written; only update the tab when it is still the one in front.
    if (useDocumentStore.getState().doc !== doc) return true;
    const next: OpenedFile = {
      name: result.name ?? file.name,
      bytes,
      ...(!forceDialog && file.recentId ? { recentId: file.recentId } : {}),
      ...(result.handle ? { handle: result.handle } : file.handle ? { handle: file.handle } : {}),
      ...(result.path ? { path: result.path } : file.path ? { path: file.path } : {}),
    };
    await st.replaceBytes(bytes);
    useDocumentStore.getState().setFile(next);
    useDocumentStore.getState().setDirty(false);
    void getPlatform().addRecent(next).catch(() => {});
    return true;
  }, []);

  const saveAs = useCallback(async () => {
    const st = useDocumentStore.getState();
    const bytes = await currentBytes();
    if (!bytes || !st.file) return false;
    return writeTo(st.file, bytes, true);
  }, [currentBytes, writeTo]);

  const save = useCallback(async () => {
    const st = useDocumentStore.getState();
    const bytes = await currentBytes();
    if (!bytes || !st.file) return false;
    return writeTo(st.file, bytes, false);
  }, [currentBytes, writeTo]);

  /** Resolves true when it is fine to drop the current document. */
  const guardUnsaved = useCallback(async (): Promise<boolean> => {
    const st = useDocumentStore.getState();
    if (!st.doc || !st.dirty) return true;
    const choice = await useUiStore.getState().askUnsaved(st.file?.name ?? t('app.untitled'));
    if (choice === 'cancel') return false;
    if (choice === 'discard') return true;
    return save();
  }, [save, t]);

  /** Open a document in its own tab (or switch to the tab already showing it). */
  const openFile = useCallback(
    async (file: OpenedFile, password?: string) => {
      const ui = useUiStore.getState();
      if (password === undefined && file.bytes.length >= LARGE_FILE_BYTES && !findTabFor(file)) {
        ui.toast('info', t('app.largeFile', { name: file.name, size: Math.round(file.bytes.length / 2 ** 20) }));
      }
      try {
        const id = await openInNewTab(file, password);
        ui.setPasswordPrompt(null);
        if (id) void getPlatform().addRecent(file).catch(() => {});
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
    },
    [t],
  );

  const open = useCallback(async () => {
    const files = await getPlatform().openFiles({ multiple: true, filters: [PDF_FILTER] });
    for (const file of files) await openFile(file);
  }, [openFile]);

  const newBlank = useCallback(async () => {
    const bytes = await createBlankDocument();
    await openFile({ name: t('app.untitled'), bytes });
  }, [openFile, t]);

  /** Open an entry from the recents list; drops it when the file is gone. */
  const openRecent = useCallback(
    async (entry: RecentFile) => {
      const file = await getPlatform().openRecent(entry);
      if (!file) {
        await getPlatform().removeRecent(entry);
        useUiStore.getState().showError(t('dialogs.error.title'), t('dialogs.error.recentMissing', { name: entry.name }));
        return;
      }
      await openFile(file, undefined);
    },
    [openFile, t],
  );

  /** Close the active tab, asking about unsaved changes first. */
  const close = useCallback(async () => {
    if (!(await guardUnsaved())) return false;
    closeActiveTab();
    return true;
  }, [guardUnsaved]);

  /** Close one tab (bringing it to the front first so the user sees what is being asked about). */
  const closeTab = useCallback(
    async (id: string) => {
      if (!(await activateTab(id))) return false;
      return close();
    },
    [close],
  );

  /** Walk every tab with unsaved changes; resolves false when the user cancelled. */
  const confirmCloseAll = useCallback(async () => {
    for (const id of dirtyTabIds()) {
      if (!(await activateTab(id))) return false;
      if (!(await guardUnsaved())) return false;
    }
    return true;
  }, [guardUnsaved]);

  return { openFile, open, openRecent, newBlank, save, saveAs, close, closeTab, confirmCloseAll, guardUnsaved };
}
