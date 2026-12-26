// SPDX-License-Identifier: Apache-2.0
import { editorStore, exitEditMode, isEditing, withTextFonts } from '@/app/editor/editorSession';
import { listenEditorKeyboardShortcuts } from '@/app/editor/hooks/editorKeyboardShortcuts';
import { listenEditorClipboard } from '@/app/editor/editor-clipboard';
import { selectionActions } from '@/app/editor/selection-actions';
import { editActions } from '@/app/editor/edit-actions';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { readAllPages } from '@/engine/text/session';
import { readImageObjectPixels } from '@/engine/text/util/imagePixels';
import { encodeRgbaAsPng } from '@/engine/text/util/externalImageEdit';
import { showToast } from '@gladoffice/ui/toast-bus';
import { t } from '@/app/i18n.svelte';
import { fileActions } from '@/app/hooks/fileActions';
import { viewStore } from '@/app/stores/viewStore';
import { redoEditorOp, undoEditorOp } from '@/app/document/runDocumentOp';

/** Keyboard shortcuts and clipboard behaviour that only apply while editing. */
export function listenEditorHotkeys() {
  const sel = selectionActions(editorStore);
  const actions = editActions();
  const files = fileActions();

  const hasSelection = () => {
    const v = editorStore.selection.value;
    return v.runIds.length + v.imageIds.length > 0;
  };

  const getSelectedText = () => {
    const selection = editorStore.selection.value;
    const ids = new Set(selection.runIds);
    if (ids.size === 0) return null;
    const texts: string[] = [];
    for (const page of editorStore.getState().pages) {
      for (const run of page.runs) if (ids.has(run.id)) texts.push(run.text);
    }
    if (!texts.length) return null;
    // The clipboard took only the text, never a picture selected beside it.
    const deleteText = () => {
      if (editorStore.selection.value !== selection) return;
      editorStore.selection.selectMany(selection.runIds);
      sel.deleteSelection();
    };
    return { text: texts.join('\n'), deleteText };
  };

  const cutPicture = async () => {
    const doc = editorStore.document;
    const selection = editorStore.selection.value;
    const { imageIds } = selection;
    const picture = doc
      ?.loadedPages()
      .flatMap((page) => page.images)
      .find((image) => image.id === imageIds[0]);
    // the clipboard holds one picture
    if (!doc || !picture || picture.locked || imageIds.length > 1) return;
    try {
      const pixels = readImageObjectPixels(doc, picture.pageIndex, picture.pdfiumObjPtr);
      // The clipboard takes a promise, so the write starts inside the user's gesture.
      const png = encodeRgbaAsPng(pixels!).then(
        (bytes) => new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }),
      );
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    } catch {
      showToast(t('dialogs.error.unexpected'), 'error');
      return;
    }
    if (editorStore.document === doc && editorStore.selection.value === selection)
      sel.deleteSelection();
  };

  const insertPastedText = (text: string, stripFormatting: boolean) => {
    const doc = editorStore.document;
    if (!doc) return;
    const normalised = stripFormatting
      ? text.replace(/\r\n?/g, '\n').trim()
      : text.replace(/\r\n?/g, '\n');
    if (!normalised) return;
    const pageIndex = viewStore.getState().currentPage;
    const page = doc.page(pageIndex);
    const anchor = page.display.invert(page.width / 2 - 80, page.height * 0.55);
    const cmd = new InsertTextCommand({ pageIndex, x: anchor.x, y: anchor.y, text: normalised });
    withTextFonts(normalised, () => {
      editorStore.dispatch(cmd);
      if (cmd.insertedRunId) editorStore.selection.selectOne(cmd.insertedRunId);
    });
  };

  const stopKeyboard = listenEditorKeyboardShortcuts({
    store: editorStore,
    onUndo: () => void undoEditorOp(),
    onRedo: () => void redoEditorOp(),
    onSave: () => void files.save(),
    onDelete: sel.deleteSelection,
    onDuplicate: sel.duplicateFirstSelected,
    onSelectAll: () => {
      readAllPages(editorStore);
      const ids = editorStore.getState().pages.flatMap((p) => p.runs.map((r) => r.id));
      if (ids.length > 0) editorStore.selection.selectMany(ids);
    },
    onEscape: () => {
      const view = viewStore.getState();
      if (view.tool === 'addText') {
        view.setTool('edit');
        return;
      }
      if (hasSelection()) editorStore.selection.clear();
      else if (isEditing()) exitEditMode();
    },
    onMergeSelection: actions.mergeRuns,
  });

  const stopClipboard = listenEditorClipboard({
    getSelectedText,
    cutPicture,
    insertPastedText,
  });
  return () => {
    stopKeyboard();
    stopClipboard();
  };
}
