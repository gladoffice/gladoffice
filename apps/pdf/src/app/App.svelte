<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Ribbon from './components/ribbon/Ribbon.svelte';
  import LeftPanel from './components/panels/LeftPanel.svelte';
  import CommentedPageStage from './components/stage/CommentedPageStage.svelte';
  import XfaWarningHost from './components/dialogs/XfaWarningHost.svelte';
  import StatusBar from './components/StatusBar.svelte';
  import WelcomeScreen from './components/WelcomeScreen.svelte';
  import PasswordDialog from './components/dialogs/PasswordDialog.svelte';
  import ErrorDialog from './components/dialogs/ErrorDialog.svelte';
  import Dialogs from './components/dialogs/Dialogs.svelte';
  import FindBar from './components/FindBar.svelte';
  import ScannedBar from './components/ScannedBar.svelte';
  import { letterKey } from '@gladoffice/ui/letter-key';
  import { lazyToastHost } from '@gladoffice/ui/svelte/lazy-part';
  import Busy from './components/Busy.svelte';
  import PropertiesPanel from './components/panels/PropertiesPanel.svelte';
  import { annotateSlot } from './annotate/slot.svelte';
  import { uiStore } from './stores/uiStore';
  import { annotationStore } from './stores/annotationStore';
  import { formStore } from './forms/formActions';
  import { documentStore } from './stores/documentStore';
  import { viewStore } from './stores/viewStore';
  import { listenKeyboardShortcuts } from './hooks/keyboardShortcuts';
  import { listenEditorHotkeys } from './editor/editor-hotkeys';
  // the shared toast, loaded with the first toast (shell.md, One editor toast)
  const toastHost = lazyToastHost();

  const document = documentStore;
  const view = viewStore;
  const annotation = annotationStore;
  const form = formStore;
  const hasDoc = $derived(document.current.doc !== null);
  const editing = $derived(
    hasDoc && (view.current.tool === 'edit' || view.current.tool === 'addText'),
  );
  const showProps = $derived(
    editing ||
      (hasDoc && annotation.current.selected !== null) ||
      (hasDoc && view.current.tab === 'forms' && form.current.selected !== null),
  );
  $effect(listenKeyboardShortcuts);
  $effect(() => {
    if (editing) return listenEditorHotkeys();
  });

  /**
   * While text waits for its font, the box it is typed in stays open (its edits land in order);
   * what would act on the document before that text is in it is held back.
   */
  function heldForFont(event: KeyboardEvent | InputEvent): boolean {
    if (uiStore.getState().busy !== 'textFonts') return false;
    if (!(event.target as Element).closest('.pdf-editor-run')) return true;
    if (!('key' in event) || event.altKey || !(event.ctrlKey || event.metaKey)) return false;
    return ['z', 'y', 'd', 'm'].includes(letterKey(event));
  }
</script>

<div
  class="pdf-app"
  inert={uiStore.current.inert}
  onkeydowncapture={(event) => {
    if (heldForFont(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }}
  onbeforeinputcapture={(event) => {
    if (heldForFont(event)) event.preventDefault();
  }}
>
  <Ribbon />
  <div class="pdf-workspace" data-testid="pdf-workspace">
    <div class="workspace-main">
      {#if hasDoc || document.current.loading}<LeftPanel />{/if}
      <main class="document-column">
        {#if hasDoc}<ScannedBar /><FindBar />{/if}
        <div class="stage-slot">
          {#if hasDoc}<CommentedPageStage />{:else if !document.current.loading}<WelcomeScreen
            />{/if}
        </div>
      </main>
    </div>
    {#if showProps}<PropertiesPanel />{/if}
    <!-- Annotate for AI: beside the page, below it on a phone, never over it -->
    {#if annotateSlot.parts?.state.active}
      {@const { Bar, t, send } = annotateSlot.parts}
      <Bar {t} {send} />
    {/if}
  </div>
  <StatusBar />
  <PasswordDialog />
  <ErrorDialog />
  <Dialogs />
  <XfaWarningHost />
  {#if toastHost.component}<toastHost.component />{/if}
</div>
<!-- outside, as its Cancel must work while the editor is inert -->
<Busy />

<style>
  .pdf-app {
    display: flex;
    height: 100%;
    flex-direction: column;
    overflow: hidden;
    background-color: var(--bg-hover-subtle);
    color: var(--text-primary);
  }

  .pdf-workspace {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
  }

  @media (width >= 40rem) {
    .pdf-workspace {
      flex-direction: row;
    }
  }

  .workspace-main {
    display: flex;
    min-height: 0;
    min-width: 0;
    flex: 1;
  }

  .document-column {
    position: relative;
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
  }

  .stage-slot {
    position: relative;
    min-height: 0;
    flex: 1;
  }
</style>
