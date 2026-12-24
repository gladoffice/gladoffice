// SPDX-License-Identifier: Apache-2.0
import {
  hasKeyboardOwner,
  isEditableTarget as isEditable,
  navigationAction,
} from '@/app/view/keyboard-navigation';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { documentStore } from '@/app/stores/documentStore';
import { redoEditorOp, undoEditorOp } from '@/app/document/runDocumentOp';
import { annotationStore } from '@/app/stores/annotationStore';
import { annotationActions } from '@/app/annotations/annotationActions';
import { textRange } from '@/engine/pdfium/textsel';
import { formActions, formStore } from '@/app/forms/formActions';
import { convertActions } from '@/app/convert/convertActions';
import { selectedImage } from '@/app/view/image-selection';
import { letterKey } from '@gladoffice/ui/letter-key';

export function listenKeyboardShortcuts() {
  // Open, Save and Save As belong to the host shell, which catches their shortcuts first.
  const onKey = (e: KeyboardEvent) => {
    if (hasKeyboardOwner(e, uiStore.getState().dialog !== null, false)) return;
    const mod = e.ctrlKey || e.metaKey;
    const view = viewStore.getState();
    const hasDoc = documentStore.getState().doc !== null;
    const stage = document.querySelector<HTMLElement>('[data-testid="page-stage"]');
    const navigation = navigationAction(e, {
      pageCount: documentStore.getState().pages.length,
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
    if (mod && letterKey(e) === 'p' && hasDoc) {
      e.preventDefault();
      uiStore.getState().openDialog('print');
    } else if (
      mod &&
      letterKey(e) === 'z' &&
      hasDoc &&
      view.tool !== 'edit' &&
      view.tool !== 'addText' &&
      !isEditable(e.target)
    ) {
      e.preventDefault();
      void (e.shiftKey ? redoEditorOp() : undoEditorOp());
    } else if (
      mod &&
      letterKey(e) === 'y' &&
      hasDoc &&
      view.tool !== 'edit' &&
      view.tool !== 'addText' &&
      !isEditable(e.target)
    ) {
      e.preventDefault();
      void redoEditorOp();
    } else if (mod && (e.key === '=' || e.key === '+') && hasDoc) {
      e.preventDefault();
      view.zoomIn();
    } else if (mod && e.key === '-' && hasDoc) {
      e.preventDefault();
      view.zoomOut();
    } else if (
      // The artboard editors' zoom keys (docs/spec/editors.md, PDF status bar zoom group):
      // Alt+digit types a character on some layouts, so the Alt ones match the key code.
      mod &&
      e.altKey &&
      !e.shiftKey &&
      (e.code === 'Digit0' || e.code === 'Digit1') &&
      hasDoc &&
      !isEditable(e.target)
    ) {
      e.preventDefault();
      if (e.code === 'Digit0') view.setZoomMode('fit-width');
      else view.setZoom(1);
    } else if (mod && !e.altKey && e.key === '0' && hasDoc) {
      e.preventDefault();
      view.setZoomMode('fit-page');
    } else if (mod && letterKey(e) === 'f' && hasDoc) {
      e.preventDefault();
      annotationStore.getState().setFindOpen(true);
    } else if (
      mod &&
      letterKey(e) === 'c' &&
      hasDoc &&
      !isEditable(e.target) &&
      view.tool !== 'edit'
    ) {
      const sel = annotationStore.getState().textSelection;
      const image = selectedImage();
      const doc = documentStore.getState().doc;
      if (sel && doc && sel.count > 0) {
        e.preventDefault();
        void navigator.clipboard?.writeText(textRange(doc, sel.pageIndex, sel.start, sel.count));
      } else if (image && view.tool === 'select') {
        e.preventDefault();
        void convertActions.copyImage(image.pageIndex, image.objectIndex);
      }
    } else if (
      !mod &&
      !isEditable(e.target) &&
      hasDoc &&
      view.tool !== 'edit' &&
      view.tool !== 'addText'
    ) {
      const annot = annotationStore.getState();
      const field = formStore.getState().selected;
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
        else if (annot.imageSelection) annot.setImageSelection(null);
        else if (view.tool !== 'hand') view.setTool('hand');
      } else if (!e.altKey && !e.shiftKey) {
        const letter = letterKey(e);
        if (letter === 'h') view.setTool('hand');
        else if (letter === 'v') view.setTool('select');
      }
    }
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
