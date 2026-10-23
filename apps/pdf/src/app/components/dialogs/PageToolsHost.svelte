<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { lang, watch } from '@/web-svelte/reactive';
  import { useDocumentStore } from '@/app/stores/documentStore';
  import { useUiStore, type DialogRequest } from '@/app/stores/uiStore';
  import { pageActions } from '@/app/document/pageActions';
  import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
  import PageToolsDialog from '@/web-svelte/PageToolsDialog.svelte';

  let { request }: { request: DialogRequest } = $props();
  const document = watch(useDocumentStore);
  const doc = $derived(document.current.doc);
  const pages = $derived(document.current.pages);
  // Bind each modal to the exact document and request that opened it.
  const owner = useDocumentStore.getState().doc;
  const mode = $derived(
    request.kind === 'pageSize' ? 'size' : request.kind === 'nup' ? 'nup' : 'grid',
  );
  const close = () => {
    if (useUiStore.getState().dialog === request) useUiStore.getState().closeDialog();
  };
  $effect(() => {
    if (doc !== owner || !doc) close();
  });
  const allowed = () => {
    if (!owner || owner.isDisposed || useDocumentStore.getState().doc !== owner) return false;
    const permissions = readPermissions(owner);
    return isOwnerUnlocked(owner) || (mode === 'size' ? permissions.modify : permissions.copy);
  };
</script>

{#if owner && doc && doc === owner && pages[0]}
  <PageToolsDialog
    {mode}
    lang={lang()}
    documentKey={doc}
    pageCount={pages.length}
    firstPageSize={{ width: pages[0].width, height: pages[0].height }}
    canApply={allowed()}
    onClose={close}
    onApply={async (action, signal) => {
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
    }}
  />
{/if}
