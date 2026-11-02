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
  import Toasts from './components/Toasts.svelte';
  import Busy from './components/Busy.svelte';
  import PropertiesPanel from './components/panels/PropertiesPanel.svelte';
  import { uiStore } from './stores/uiStore';
  import { annotationStore } from './stores/annotationStore';
  import { formStore } from './forms/formActions';
  import { documentStore } from './stores/documentStore';
  import { viewStore } from './stores/viewStore';
  import { listenKeyboardShortcuts } from './hooks/keyboardShortcuts';
  import { listenEditorHotkeys } from './editor/editor-hotkeys';
  import { watch } from '@/web-svelte/reactive';

  const document = watch(documentStore);
  const view = watch(viewStore);
  const annotation = watch(annotationStore);
  const form = watch(formStore);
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
</script>

<div
  class="flex h-full flex-col overflow-hidden bg-slate-100 text-slate-900"
  onkeydowncapture={(event) => {
    if (uiStore.getState().busy === 'textFonts') {
      event.preventDefault();
      event.stopPropagation();
    }
  }}
  onbeforeinputcapture={(event) => {
    if (uiStore.getState().busy === 'textFonts') event.preventDefault();
  }}
>
  <Ribbon />
  <div class="flex min-h-0 flex-1 flex-col sm:flex-row" data-testid="pdf-workspace">
    <div class="flex min-h-0 min-w-0 flex-1">
      {#if hasDoc || document.current.loading}<LeftPanel />{/if}
      <main class="relative flex min-w-0 flex-1 flex-col">
        {#if hasDoc}<ScannedBar /><FindBar />{/if}
        <div class="relative min-h-0 flex-1">
          {#if hasDoc}<CommentedPageStage />{:else if !document.current.loading}<WelcomeScreen />{/if}
        </div>
      </main>
    </div>
    {#if showProps}<PropertiesPanel />{/if}
  </div>
  <StatusBar />
  <PasswordDialog />
  <ErrorDialog />
  <Dialogs />
  <XfaWarningHost />
  <Busy />
  <Toasts />
</div>
