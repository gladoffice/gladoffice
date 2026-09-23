import { useEffect } from 'react';
import { useFileActions } from './useFileActions';
import { useViewStore } from '@/app/stores/viewStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { annotationActions } from '@/app/annotations/annotationActions';
import { textRange } from '@/engine/pdfium/textsel';
import { formActions, useFormStore } from '@/app/forms/formActions';
import { activateAdjacentTab } from '@/app/document/tabs';

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

export function useKeyboardShortcuts() {
  const actions = useFileActions();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const view = useViewStore.getState();
      const hasDoc = useDocumentStore.getState().doc !== null;
      if ((e.ctrlKey && e.key === 'Tab') || (e.ctrlKey && (e.key === 'PageDown' || e.key === 'PageUp'))) {
        e.preventDefault();
        void activateAdjacentTab(e.key === 'PageUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1);
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void actions.open();
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void actions.newBlank();
      } else if (mod && e.key.toLowerCase() === 's' && hasDoc) {
        e.preventDefault();
        void (e.shiftKey ? actions.saveAs() : actions.save());
      } else if (mod && e.key.toLowerCase() === 'p' && hasDoc) {
        e.preventDefault();
        useUiStore.getState().openDialog('print');
      } else if (mod && e.key.toLowerCase() === 'w' && hasDoc) {
        e.preventDefault();
        void actions.close();
      } else if (mod && e.key.toLowerCase() === 'z' && hasDoc && view.tool !== 'edit' && view.tool !== 'addText' && !isEditable(e.target)) {
        e.preventDefault();
        void (e.shiftKey ? redoDocumentOp() : undoDocumentOp());
      } else if (mod && e.key.toLowerCase() === 'y' && hasDoc && view.tool !== 'edit' && view.tool !== 'addText' && !isEditable(e.target)) {
        e.preventDefault();
        void redoDocumentOp();
      } else if (mod && (e.key === '=' || e.key === '+') && hasDoc) {
        e.preventDefault();
        view.zoomIn();
      } else if (mod && e.key === '-' && hasDoc) {
        e.preventDefault();
        view.zoomOut();
      } else if (mod && e.key === '0' && hasDoc) {
        e.preventDefault();
        view.setZoomMode('fit-page');
      } else if (mod && e.key === '1' && hasDoc) {
        e.preventDefault();
        view.setZoom(1);
      } else if (mod && e.key.toLowerCase() === 'f' && hasDoc) {
        e.preventDefault();
        useAnnotationStore.getState().setFindOpen(true);
      } else if (mod && e.key.toLowerCase() === 'c' && hasDoc && !isEditable(e.target) && view.tool !== 'edit') {
        const sel = useAnnotationStore.getState().textSelection;
        const doc = useDocumentStore.getState().doc;
        if (sel && doc && sel.count > 0) {
          e.preventDefault();
          void navigator.clipboard?.writeText(textRange(doc, sel.pageIndex, sel.start, sel.count));
        }
      } else if (!mod && !isEditable(e.target) && hasDoc && view.tool !== 'edit' && view.tool !== 'addText') {
        const annot = useAnnotationStore.getState();
        const field = useFormStore.getState().selected;
        if ((e.key === 'Delete' || e.key === 'Backspace') && field && view.tab === 'forms') {
          e.preventDefault();
          void formActions.remove(field.pageIndex, field.index);
        } else if ((e.key === 'Delete' || e.key === 'Backspace') && annot.selected && !annot.editing) {
          e.preventDefault();
          void annotationActions.remove(annot.selected.pageIndex, annot.selected.index);
        } else if (e.key === 'Escape') {
          if (annot.findOpen) annot.setFindOpen(false);
          else if (annot.selected) annot.select(null);
          else if (annot.textSelection) annot.setTextSelection(null);
          else if (view.tool !== 'hand') view.setTool('hand');
        } else if (e.key === 'h') view.setTool('hand');
        else if (e.key === 'v') view.setTool('select');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions]);
}
