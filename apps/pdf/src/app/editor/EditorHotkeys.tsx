import { useCallback, useEffect } from 'react';
import { editorStore, exitEditMode, isEditing, withTextFonts } from '@/app/editor/editorSession';
import { useEditorKeyboardShortcuts } from '@/app/editor/hooks/useEditorKeyboardShortcuts';
import { listenEditorClipboard } from '@/app/editor/editor-clipboard';
import { selectionActions } from '@/app/editor/selection-actions';
import { editActions } from '@/app/editor/edit-actions';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { readAllPages } from '@/engine/text/session';
import { useFileActions } from '@/app/hooks/useFileActions';
import { useViewStore } from '@/app/stores/viewStore';
import { redoEditorOp, undoEditorOp } from '@/app/document/runDocumentOp';

/** Keyboard shortcuts and clipboard behaviour that only apply while editing. */
export function EditorHotkeys() {
  const sel = selectionActions(editorStore);
  const actions = editActions();
  const files = useFileActions();

  const hasSelection = useCallback(() => {
    const v = editorStore.selection.value;
    return v.runIds.length + v.imageIds.length > 0;
  }, []);

  const getSelectedText = useCallback(() => {
    const ids = new Set(editorStore.selection.value.runIds);
    if (ids.size === 0) return null;
    const texts: string[] = [];
    for (const page of editorStore.getState().pages) {
      for (const run of page.runs) if (ids.has(run.id)) texts.push(run.text);
    }
    return texts.length ? texts.join('\n') : null;
  }, []);

  const insertPastedText = useCallback((text: string, stripFormatting: boolean) => {
    const doc = editorStore.document;
    if (!doc) return;
    const normalised = stripFormatting
      ? text.replace(/\r\n?/g, '\n').trim()
      : text.replace(/\r\n?/g, '\n');
    if (!normalised) return;
    const pageIndex = useViewStore.getState().currentPage;
    const page = doc.page(pageIndex);
    const anchor = page.display.invert(page.width / 2 - 80, page.height * 0.55);
    const cmd = new InsertTextCommand({ pageIndex, x: anchor.x, y: anchor.y, text: normalised });
    withTextFonts(normalised, () => {
      editorStore.dispatch(cmd);
      if (cmd.insertedRunId) editorStore.selection.selectOne(cmd.insertedRunId);
    });
  }, []);

  useEditorKeyboardShortcuts({
    store: editorStore,
    onUndo: useCallback(() => void undoEditorOp(), []),
    onRedo: useCallback(() => void redoEditorOp(), []),
    onSave: useCallback(() => void files.save(), [files]),
    onDelete: sel.deleteSelection,
    onDuplicate: sel.duplicateFirstSelected,
    onSelectAll: useCallback(() => {
      readAllPages(editorStore);
      const ids = editorStore.getState().pages.flatMap((p) => p.runs.map((r) => r.id));
      if (ids.length > 0) editorStore.selection.selectMany(ids);
    }, []),
    onToggleHelp: useCallback(() => {}, []),
    onOpenFind: useCallback(() => {}, []),
    onFindNext: useCallback(() => {}, []),
    onEscape: useCallback(() => {
      const view = useViewStore.getState();
      if (view.tool === 'addText') {
        view.setTool('edit');
        return;
      }
      if (hasSelection()) editorStore.selection.clear();
      else if (isEditing()) exitEditMode();
    }, [hasSelection]),
    onMergeSelection: actions.mergeRuns,
  });

  useEffect(
    () =>
      listenEditorClipboard({
        hasSelection,
        getSelectedText,
        deleteSelection: () => selectionActions(editorStore).deleteSelection(),
        insertPastedText,
      }),
    [hasSelection, getSelectedText, insertPastedText],
  );

  return null;
}
