import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { getPlatform, PDF_FILTER, type OpenedFile, type RecentFile } from '@/platform';
import { isPdfError } from '@/engine/errors';
import { createBlankDocument } from '@/engine/pdfium/create';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useViewStore } from '@/app/stores/viewStore';
import { currentDocumentBytes } from '@/app/editor/editorSession';

/** File-level actions shared by the ribbon, the File menu, shortcuts and drag-and-drop. */
export function useFileActions() {
  const { t } = useTranslation();

  const currentBytes = useCallback((): Promise<Uint8Array | null> => currentDocumentBytes(), []);

  const writeTo = useCallback(async (file: OpenedFile, bytes: Uint8Array, forceDialog: boolean) => {
    const st = useDocumentStore.getState();
    const result =
      forceDialog || (!file.handle && !file.path)
        ? await getPlatform().saveAs(file.name, bytes, [PDF_FILTER])
        : await getPlatform().save(file, bytes);
    if (!result.ok) return false;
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

  const openFile = useCallback(
    async (file: OpenedFile, password?: string) => {
      const ui = useUiStore.getState();
      // A password retry is the same file; only a different document needs the guard.
      if (password === undefined && !(await guardUnsaved())) return;
      try {
        await useDocumentStore.getState().openBytes(file, password);
        ui.setPasswordPrompt(null);
        useViewStore.getState().goToPage(0);
        void getPlatform().addRecent(file).catch(() => {});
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
        ui.showError(t('dialogs.error.title'), e instanceof Error ? e.message : String(e));
      }
    },
    [t, guardUnsaved],
  );

  const open = useCallback(async () => {
    if (!(await guardUnsaved())) return;
    const files = await getPlatform().openFiles({ filters: [PDF_FILTER] });
    const file = files[0];
    if (file) await openFile(file);
  }, [openFile, guardUnsaved]);

  const newBlank = useCallback(async () => {
    if (!(await guardUnsaved())) return;
    const bytes = await createBlankDocument();
    await openFile({ name: t('app.untitled'), bytes });
  }, [openFile, t, guardUnsaved]);

  /** Open an entry from the recents list; drops it when the file is gone. */
  const openRecent = useCallback(
    async (entry: RecentFile) => {
      if (!(await guardUnsaved())) return;
      const file = await getPlatform().openRecent(entry);
      if (!file) {
        await getPlatform().removeRecent(entry);
        useUiStore.getState().showError(t('dialogs.error.title'), t('dialogs.error.recentMissing', { name: entry.name }));
        return;
      }
      await openFile(file, undefined);
    },
    [guardUnsaved, openFile, t],
  );

  const close = useCallback(async () => {
    if (!(await guardUnsaved())) return;
    useDocumentStore.getState().close();
  }, [guardUnsaved]);

  return { openFile, open, openRecent, newBlank, save, saveAs, close, guardUnsaved };
}
