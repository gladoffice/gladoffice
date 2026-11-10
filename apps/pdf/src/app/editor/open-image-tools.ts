// SPDX-License-Identifier: Apache-2.0
import { i18next } from '@/app/i18n';
import { editorStore } from './editorSession';
import { captureImageToolsSession } from './image-tools-session';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';

export function openImageTools(mode: 'crop' | 'cutout' | 'opacity' | 'edit'): boolean {
  if (uiStore.getState().busy) return false;
  const source = documentStore.getState().doc;
  const session = captureImageToolsSession(editorStore, {
    canEdit: () => {
      const current = documentStore.getState().doc;
      return (
        !!source &&
        current === source &&
        !source.isDisposed &&
        (isOwnerUnlocked(source) || readPermissions(source).modify)
      );
    },
  });
  if (!session) {
    uiStore.getState().toast('info', i18next.t('imageTools.unavailable'));
    return false;
  }
  uiStore
    .getState()
    .openDialog('imageTools', { mode, session, returnFocus: document.activeElement });
  return true;
}
