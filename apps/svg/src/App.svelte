<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import CanvasStage from './components/CanvasStage/CanvasStage.svelte'
  import MenuBar from './components/MenuBar/MenuBar.svelte'
  import PanelErrorBoundary from './components/PanelErrorBoundary/PanelErrorBoundary.svelte'
  import SidePanel from './components/SidePanel/SidePanel.svelte'
  import Toolbar from './components/Toolbar/Toolbar.svelte'
  import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts.svelte'
  import { usePlayback } from './hooks/usePlayback.svelte'
  import { codePane, timeline } from './lazy-parts'
  import { setEditor, type Editor } from './store/editor.svelte'
  import { htmlLang, isLang } from '@gladoffice/i18n'
  import type { FrontSignal } from '@gladoffice/platform/front'

  let {
    editor,
    front,
    onImportLottie,
  }: {
    editor: Editor
    /** the tab is in front (`EditorContext.front`) */
    front?: FrontSignal | undefined
    onImportLottie(): void
  } = $props()

  // One editor per tab, for the tab's whole life.
  // svelte-ignore state_referenced_locally
  setEditor(editor)
  // svelte-ignore state_referenced_locally
  useKeyboardShortcuts(editor)
  // svelte-ignore state_referenced_locally
  usePlayback(editor, front)

  const mode = $derived(editor.mode.mode)
  // the pane stays once it has loaded; a failed load says so on each entry into Code mode
  // (svg-editor.md, Code mode)
  const CodePane = $derived(
    editor.mode.code
      ? codePane.need(() => editor.showToast(editor.t('code.loadFailed'), 'error'))
      : codePane.component,
  )
</script>

<!-- Focusable, so a click anywhere in the editor keeps its shortcuts with this tab. -->
<div
  class={['gladoffice-svg', editor.mode.code && 'is-code']}
  data-theme={editor.theme}
  lang={isLang(editor.locale) ? htmlLang(editor.locale) : editor.locale}
  tabindex="-1"
>
  <MenuBar {onImportLottie} />
  <Toolbar />
  <PanelErrorBoundary panelKey="panel.canvas" fallbackClassName="canvas-stage">
    <CanvasStage />
  </PanelErrorBoundary>
  {#if CodePane}
    <PanelErrorBoundary panelKey="code.region" fallbackClassName="code-pane">
      <CodePane />
    </PanelErrorBoundary>
  {/if}
  <PanelErrorBoundary panelKey="panel.inspector" fallbackClassName="side-panel">
    <SidePanel />
  </PanelErrorBoundary>
  {#if mode === 'animate'}
    {@const Timeline = timeline.need()}
    {#if Timeline}
      <PanelErrorBoundary panelKey="panel.timeline" fallbackClassName="timeline-dock">
        <Timeline />
      </PanelErrorBoundary>
    {/if}
  {/if}
</div>
