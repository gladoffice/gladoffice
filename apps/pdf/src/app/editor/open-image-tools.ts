// SPDX-License-Identifier: Apache-2.0
import { showToast } from '@gladoffice/ui/toast-bus';
import { i18next } from '@/app/i18n';
import { editorStore } from './editorSession';
import { captureImageToolsSession } from './image-tools-session';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';

/** Whether the open document is still the one open now and may be changed. */
export function documentEditable(): () => boolean {
  const source = documentStore.getState().doc;
  return () => {
    const current = documentStore.getState().doc;
    return (
      !!source &&
      current === source &&
      !source.isDisposed &&
      (isOwnerUnlocked(source) || readPermissions(source).modify)
    );
  };
}

/** `tab`: Edit picture in a new tab (docs/spec/image-editor.md, Linked tab) */
export function openImageTools(mode: 'crop' | 'cutout' | 'opacity' | 'edit' | 'tab'): boolean {
  if (uiStore.getState().busy) return false;
  const session = captureImageToolsSession(editorStore, { canEdit: documentEditable() });
  if (!session) {
    showToast(i18next.t('imageTools.unavailable'), 'info');
    return false;
  }
  uiStore
    .getState()
    .openDialog('imageTools', { mode, session, returnFocus: document.activeElement });
  return true;
}
