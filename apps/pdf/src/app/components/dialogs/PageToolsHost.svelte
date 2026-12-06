<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { lang } from '@/web-svelte/reactive';
  import { documentStore } from '@/app/stores/documentStore';
  import { uiStore, type DialogRequest } from '@/app/stores/uiStore';
  import { pageActions } from '@/app/document/pageActions';
  import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
  import PageToolsDialog from '@/web-svelte/PageToolsDialog.svelte';

  // Dialogs.svelte closes the request when its source is no longer the open one, so this
  // host lives with that source; an edit of it installs a new wrapper, which the dialog then
  // acts on (docs/spec/pdf-source-lifetime.md, Dialogs loaded on use)
  let { request }: { request: DialogRequest } = $props();
  const source = {};
  const document = documentStore;
  const doc = $derived(document.current.doc);
  const pages = $derived(document.current.pages);
  const mode = $derived(
    request.kind === 'pageSize' ? 'size' : request.kind === 'nup' ? 'nup' : 'grid',
  );
  const close = () => {
    if (uiStore.getState().dialog === request) uiStore.getState().closeDialog();
  };
  $effect(() => {
    if (!doc) close();
  });
  // reads the reactive document, so a version an Undo restores sets Apply too
  const allowed = () => {
    const owner = doc;
    if (!owner || owner.isDisposed) return false;
    const permissions = readPermissions(owner);
    return isOwnerUnlocked(owner) || (mode === 'size' ? permissions.modify : permissions.copy);
  };
</script>

{#if doc && pages[0]}
  <PageToolsDialog
    {mode}
    lang={lang()}
    documentKey={source}
    pageCount={pages.length}
    firstPageSize={{ width: pages[0].width, height: pages[0].height }}
    canApply={allowed()}
    onClose={close}
    onApply={async (action, signal) => {
      const owner = documentStore.getState().doc;
      if (!owner || !allowed()) return false;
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
