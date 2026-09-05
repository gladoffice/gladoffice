import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { getPlatform, PDF_FILTER, type OpenedFile } from '@/platform';
import { isPdfError } from '@/engine/errors';
import { createBlankDocument } from '@/engine/pdfium/create';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useViewStore } from '@/app/stores/viewStore';

/** File-level actions shared by the ribbon, the File menu, shortcuts and drag-and-drop. */
export function useFileActions() {
  const { t } = useTranslation();

  const openFile = useCallback(
    async (file: OpenedFile, password?: string) => {
      const ui = useUiStore.getState();
      try {
        await useDocumentStore.getState().openBytes(file, password);
        ui.setPasswordPrompt(null);
        useViewStore.getState().goToPage(0);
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
    [t],
  );

  const open = useCallback(async () => {
    const files = await getPlatform().openFiles({ filters: [PDF_FILTER] });
    const file = files[0];
    if (file) await openFile(file);
  }, [openFile]);

  const newBlank = useCallback(async () => {
    const bytes = await createBlankDocument();
    await openFile({ name: t('app.untitled'), bytes });
    useDocumentStore.getState().setDirty(true);
  }, [openFile, t]);

  const currentBytes = useCallback((): Uint8Array | null => {
    const { doc, file } = useDocumentStore.getState();
    if (!doc || !file) return null;
    return doc.save({ incremental: true });
  }, []);

  const saveAs = useCallback(async () => {
    const st = useDocumentStore.getState();
    const bytes = currentBytes();
    if (!bytes || !st.file) return false;
    const result = await getPlatform().saveAs(st.file.name, bytes, [PDF_FILTER]);
    if (!result.ok) return false;
    const file: OpenedFile = {
      name: result.name ?? st.file.name,
      bytes,
      ...(result.handle ? { handle: result.handle } : {}),
      ...(result.path ? { path: result.path } : {}),
    };
    await st.replaceBytes(bytes);
    useDocumentStore.getState().setFile(file);
    useDocumentStore.getState().setDirty(false);
    return true;
  }, [currentBytes]);

  const save = useCallback(async () => {
    const st = useDocumentStore.getState();
    const bytes = currentBytes();
    if (!bytes || !st.file) return false;
    if (!st.file.handle && !st.file.path) return saveAs();
    const result = await getPlatform().save(st.file, bytes);
    if (!result.ok) return false;
    await st.replaceBytes(bytes);
    useDocumentStore.getState().setDirty(false);
    return true;
  }, [currentBytes, saveAs]);

  const close = useCallback(() => {
    useDocumentStore.getState().close();
  }, []);

  return { openFile, open, newBlank, save, saveAs, close };
}
