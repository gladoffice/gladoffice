<script lang="ts">
  import './i18n/dicts'
  import { untrack } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import type { ArtboardDocument } from './types'
  import { editor } from './store/editorStore.svelte'
  import { createAutosave, type AutosaveStore } from './store/autosave'
  import { ensureDocumentFonts } from './fonts/loader'
  import { fontAvailability } from './fonts/catalog'
  import { setEditorConfig, type EditorConfig } from './components/config'
  import { bindShortcuts } from './components/shortcuts'
  import { ui } from './components/uiState.svelte'
  import CanvasViewport from './components/canvas/CanvasViewport.svelte'
  import BulkCreateDialog from './components/dialogs/BulkCreateDialog.svelte'
  import CommandPalette from './components/dialogs/CommandPalette.svelte'
  import ExportDialog from './components/dialogs/ExportDialog.svelte'
  import PresentMode from './components/dialogs/PresentMode.svelte'
  import ResizeDialog from './components/dialogs/ResizeDialog.svelte'
  import ShortcutsDialog from './components/dialogs/ShortcutsDialog.svelte'
  import PagesBar from './components/panels/PagesBar.svelte'
  import PanelRail from './components/panels/PanelRail.svelte'
  import PanelSheet from './components/panels/PanelSheet.svelte'
  import PanelTabs from './components/panels/PanelTabs.svelte'
  import StatusBar from './components/panels/StatusBar.svelte'
  import ContextToolbar from './components/toolbar/ContextToolbar.svelte'
  import TopBar from './components/toolbar/TopBar.svelte'

  /**
   * The whole editor, filling its container. It edits a copy of `doc` (loaded on mount) and
   * hands every change to `config.onSave` (debounced autosave, Ctrl/Cmd+S).
   */
  let { doc, config = {} }: { doc: ArtboardDocument; config?: EditorConfig } = $props()

  setEditorConfig(untrack(() => config))
  editor.loadDoc(untrack(() => doc))
  // request every font the document references as soon as it opens
  ensureDocumentFonts(editor.doc, fontAvailability)

  /** phone-sized layout: bottom tabs + sheets instead of side rail + drawer */
  const narrow = new MediaQuery('(max-width: 639px)')

  // phones open on the design, not on a sheet covering it
  $effect(() => {
    if (narrow.current) editor.activePanel = null
  })

  $effect(() => bindShortcuts(config))

  // autosave: debounced saves that never drop the last edit. Unmounting and hiding the
  // page (visibilitychange/pagehide) both flush a pending save.
  $effect(() => {
    const { onSave } = config
    if (!onSave) return
    const store: AutosaveStore = {
      getState: () => editor,
      // the coordinator hears about every document change from an effect
      subscribe: (listener) =>
        $effect.root(() => {
          let prev = untrack(() => editor.doc)
          $effect(() => {
            const next = editor.doc
            untrack(() => listener(editor, { doc: prev }))
            prev = next
          })
        }),
    }
    const autosave = createAutosave(store, onSave, 1500)
    const flushOnHide = () => {
      if (document.visibilityState === 'hidden') autosave.flush()
    }
    document.addEventListener('visibilitychange', flushOnHide)
    window.addEventListener('pagehide', autosave.flush)
    return () => {
      document.removeEventListener('visibilitychange', flushOnHide)
      window.removeEventListener('pagehide', autosave.flush)
      autosave.dispose()
    }
  })
</script>

<div class="oab-root flex h-full min-h-0 flex-col bg-ink-50 text-ink-900">
  <TopBar />
  <ContextToolbar />
  <div class="relative flex min-h-0 flex-1">
    {#if !narrow.current}<PanelRail />{/if}
    <div class="flex min-w-0 flex-1 flex-col">
      <div class="min-h-0 flex-1">
        <CanvasViewport />
      </div>
      {#if !ui.pagesCollapsed}<PagesBar />{/if}
      <StatusBar />
    </div>
    {#if narrow.current}<PanelSheet />{/if}
  </div>
  {#if narrow.current}<PanelTabs />{/if}

  <ExportDialog />
  <ResizeDialog />
  <BulkCreateDialog />
  {#if ui.dialog === 'commands'}<CommandPalette />{/if}
  <ShortcutsDialog />
  {#if ui.presenting}<PresentMode />{/if}
</div>
