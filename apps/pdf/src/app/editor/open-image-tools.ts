// SPDX-License-Identifier: Apache-2.0
import { i18next } from '@/app/i18n';
import { editorStore } from './editorSession';
import { captureImageToolsSession } from './image-tools-session';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';

export function openImageTools(mode: 'crop' | 'cutout' | 'opacity'): boolean {
  if (useUiStore.getState().busy) return false;
  const source = useDocumentStore.getState().doc;
  const session = captureImageToolsSession(editorStore, {
    canEdit: () => {
      const current = useDocumentStore.getState().doc;
      return (
        !!source &&
        current === source &&
        !source.isDisposed &&
        (isOwnerUnlocked(source) || readPermissions(source).modify)
      );
    },
  });
  if (!session) {
    useUiStore.getState().toast('info', i18next.t('imageTools.unavailable'));
    return false;
  }
  useUiStore
    .getState()
    .openDialog('imageTools', { mode, session, returnFocus: document.activeElement });
  return true;
}
