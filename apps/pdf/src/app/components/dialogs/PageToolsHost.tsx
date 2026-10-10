// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore, type DialogRequest } from '@/app/stores/uiStore';
import { pageActions } from '@/app/document/pageActions';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
import type { PageToolRequest } from '@/app/pages/page-tools-dialog';
import PageToolsDialog from '@/web-svelte/PageToolsDialog.svelte';

/** Bind each modal to the exact document and request that opened it. */
export function PageToolsHost({ request }: { request: DialogRequest }) {
  const { i18n } = useTranslation();
  const doc = useDocumentStore((s) => s.doc);
  const pages = useDocumentStore((s) => s.pages);
  const [owner] = useState(doc);
  const mode = request.kind === 'pageSize' ? 'size' : request.kind === 'nup' ? 'nup' : 'grid';
  const close = () => {
    if (useUiStore.getState().dialog === request) useUiStore.getState().closeDialog();
  };
  useEffect(() => {
    if (doc !== owner || !doc) close();
  });
  const allowed = () => {
    if (!owner || owner.isDisposed || useDocumentStore.getState().doc !== owner) return false;
    const permissions = readPermissions(owner);
    return isOwnerUnlocked(owner) || (mode === 'size' ? permissions.modify : permissions.copy);
  };
  if (!owner || !doc || doc !== owner || !pages[0]) return null;
  return (
    <SvelteFeature
      component={PageToolsDialog}
      props={{
        mode,
        lang: i18n.resolvedLanguage ?? i18n.language,
        documentKey: doc,
        pageCount: pages.length,
        firstPageSize: { width: pages[0].width, height: pages[0].height },
        canApply: allowed(),
        onClose: close,
        onApply: async (action: PageToolRequest, signal: AbortSignal) => {
          if (!allowed()) return false;
          const guard = { document: owner, signal, canApply: allowed };
          const ok =
            action.type === 'size'
              ? await pageActions.scaleToPaper(action.size, guard)
              : action.type === 'nup'
                ? await pageActions.nup(action.options, guard)
                : await pageActions.splitGrid(action.count, guard);
          if (ok) close();
          return ok;
        },
      }}
    />
  );
}
