import { useEffect } from 'react';
import { useFileActions } from './useFileActions';
import { useViewStore } from '@/app/stores/viewStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';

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
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void actions.open();
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void actions.newBlank();
      } else if (mod && e.key.toLowerCase() === 's' && hasDoc) {
        e.preventDefault();
        void (e.shiftKey ? actions.saveAs() : actions.save());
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
      } else if (!mod && !isEditable(e.target) && hasDoc) {
        if (e.key === 'h') view.setTool('hand');
        else if (e.key === 'v') view.setTool('select');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions]);
}
