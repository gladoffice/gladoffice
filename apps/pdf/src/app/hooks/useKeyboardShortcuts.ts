import { useEffect } from 'react';
import {
  hasKeyboardOwner,
  isEditableTarget as isEditable,
  navigationAction,
} from '@/app/view/keyboard-navigation';
import { useViewStore } from '@/app/stores/viewStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { annotationActions } from '@/app/annotations/annotationActions';
import { textRange } from '@/engine/pdfium/textsel';
import { formActions, useFormStore } from '@/app/forms/formActions';

export function useKeyboardShortcuts() {
  // Open, Save and Save As belong to the host shell, which catches their shortcuts first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (hasKeyboardOwner(e, useUiStore.getState().dialog !== null, false)) return;
      const mod = e.ctrlKey || e.metaKey;
      const view = useViewStore.getState();
      const hasDoc = useDocumentStore.getState().doc !== null;
      const stage = document.querySelector<HTMLElement>('[data-testid="page-stage"]');
      const navigation = navigationAction(e, {
        pageCount: useDocumentStore.getState().pages.length,
        currentPage: view.currentPage,
        facing: view.facing,
        editing: view.tool === 'edit' || view.tool === 'addText',
        dialogOpen: false,
        viewportHeight: stage?.clientHeight ?? 0,
      });
      if (navigation && stage) {
        e.preventDefault();
        if (navigation.kind === 'page') {
          view.goToPage(navigation.page);
          if (navigation.focusThumbnail) {
            view.selectPage(navigation.page, 'single');
            document
              .querySelector<HTMLElement>(`[data-testid="thumb-${navigation.page}"]`)
              ?.focus({ preventScroll: true });
          }
        } else {
          stage.scrollTop =
            navigation.kind === 'edge'
              ? navigation.edge === 'start'
                ? 0
                : stage.scrollHeight
              : Math.max(0, stage.scrollTop + navigation.delta);
          stage.dispatchEvent(new Event('scroll'));
        }
        return;
      }
      if (mod && e.key.toLowerCase() === 'p' && hasDoc) {
        e.preventDefault();
        useUiStore.getState().openDialog('print');
      } else if (
        mod &&
        e.key.toLowerCase() === 'z' &&
        hasDoc &&
        view.tool !== 'edit' &&
        view.tool !== 'addText' &&
        !isEditable(e.target)
      ) {
        e.preventDefault();
        void (e.shiftKey ? redoDocumentOp() : undoDocumentOp());
      } else if (
        mod &&
        e.key.toLowerCase() === 'y' &&
        hasDoc &&
        view.tool !== 'edit' &&
        view.tool !== 'addText' &&
        !isEditable(e.target)
      ) {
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
      } else if (
        mod &&
        e.key.toLowerCase() === 'c' &&
        hasDoc &&
        !isEditable(e.target) &&
        view.tool !== 'edit'
      ) {
        const sel = useAnnotationStore.getState().textSelection;
        const doc = useDocumentStore.getState().doc;
        if (sel && doc && sel.count > 0) {
          e.preventDefault();
          void navigator.clipboard?.writeText(textRange(doc, sel.pageIndex, sel.start, sel.count));
        }
      } else if (
        !mod &&
        !isEditable(e.target) &&
        hasDoc &&
        view.tool !== 'edit' &&
        view.tool !== 'addText'
      ) {
        const annot = useAnnotationStore.getState();
        const field = useFormStore.getState().selected;
        if ((e.key === 'Delete' || e.key === 'Backspace') && field && view.tab === 'forms') {
          e.preventDefault();
          void formActions.remove(field.pageIndex, field.index);
        } else if (
          (e.key === 'Delete' || e.key === 'Backspace') &&
          annot.selected &&
          !annot.editing
        ) {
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
  }, []);
}
