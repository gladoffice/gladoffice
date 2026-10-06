<script lang="ts">
  import CanvasStage from './components/CanvasStage/CanvasStage.svelte'
  import MenuBar from './components/MenuBar/MenuBar.svelte'
  import PanelErrorBoundary from './components/PanelErrorBoundary/PanelErrorBoundary.svelte'
  import SidePanel from './components/SidePanel/SidePanel.svelte'
  import Timeline from './components/Timeline/Timeline.svelte'
  import Toasts from './components/Toasts/Toasts.svelte'
  import Toolbar from './components/Toolbar/Toolbar.svelte'
  import UnsavedChangesDialog from './components/UnsavedChangesDialog/UnsavedChangesDialog.svelte'
  import { useAutosave } from './hooks/useAutosave.svelte'
  import { useCloseGuard } from './hooks/useCloseGuard.svelte'
  import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts.svelte'
  import { usePlayback } from './hooks/usePlayback.svelte'
  import { useWindowTitle } from './hooks/useWindowTitle.svelte'
  import { getLocale, t } from './i18n'
  import { documentState, modeState } from './store/reactive.svelte'

  const mode = $derived(modeState.current.mode)
  useKeyboardShortcuts()
  usePlayback()
  useWindowTitle()
  const autosave = useAutosave()
  const closeGuard = useCloseGuard()

  $effect(() => {
    document.documentElement.lang = getLocale()
  })
</script>

<div class={['app-shell', mode === 'design' && 'is-design-mode']}>
  <MenuBar />
  <Toolbar />
  <PanelErrorBoundary panelKey="panel.canvas" fallbackClassName="canvas-stage">
    <CanvasStage />
  </PanelErrorBoundary>
  <PanelErrorBoundary panelKey="panel.inspector" fallbackClassName="side-panel">
    <SidePanel />
  </PanelErrorBoundary>
  {#if mode === 'animate'}
    <PanelErrorBoundary panelKey="panel.timeline" fallbackClassName="timeline-dock">
      <Timeline />
    </PanelErrorBoundary>
  {/if}
  {#if autosave.restoreAvailable}
    <aside class="autosave-restore" role="status">
      <span><strong>{t('autosave.found')}</strong> {t('autosave.restoreQuestion')}</span>
      <button type="button" class="is-primary" onclick={autosave.restore}>{t('autosave.restore')}</button>
      <button type="button" class="is-danger" onclick={autosave.discard}>{t('autosave.discard')}</button>
    </aside>
  {/if}
  {#if closeGuard.prompting}
    <UnsavedChangesDialog
      documentName={documentState.current.project.name}
      onSave={closeGuard.save}
      onDiscard={closeGuard.discard}
      onCancel={closeGuard.cancel}
    />
  {/if}
  <Toasts />
</div>
