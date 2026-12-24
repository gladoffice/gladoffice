<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { IS_MAC } from '@gladoffice/i18n'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import { letterKey } from '@gladoffice/ui/letter-key'
  import type { SceneController } from './controller.svelte'
  import Outliner from './Outliner.svelte'
  import Properties from './Properties.svelte'
  import TimelinePanel from './TimelinePanel.svelte'
  import Toolbar from './Toolbar.svelte'
  import Viewport from './Viewport.svelte'

  /**
   * The 3D editor (docs/spec/scene3d.md, The editor): the File row with the toolbar, the
   * outliner, the viewport and the properties panel. Under 900 px the panels are drawers.
   */
  let {
    controller,
    unsaved,
    canUndo,
    canRedo,
    onOpen,
    onSave,
    onSaveAs,
  }: {
    controller: SceneController
    unsaved: boolean
    canUndo: boolean
    canRedo: boolean
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
  } = $props()

  const c = $derived(controller)
  let width = $state(1200)
  let height = $state(800)
  const narrow = $derived(width < 900)
  let root = $state<HTMLDivElement>()

  // a deleted row, key or menu entry takes the focus with it to the page: the editor takes
  // it back, so Ctrl/⌘+Z and the other keys still work (scene3d.md, Viewport)
  let focused: Element | null = null
  $effect(() => {
    const editor = root
    if (!editor) return
    const into = (event: FocusEvent) => (focused = event.target as Element)
    const observer = new MutationObserver(() => {
      const now = document.activeElement
      if (focused && !focused.isConnected && (!now || now === document.body)) {
        focused = null
        editor.focus({ preventScroll: true })
      }
    })
    editor.addEventListener('focusin', into)
    observer.observe(editor, { childList: true, subtree: true })
    return () => {
      editor.removeEventListener('focusin', into)
      observer.disconnect()
    }
  })

  const everyNode = () => {
    const ids: string[] = []
    const walk = (list: typeof c.tree) => {
      for (const node of list) {
        ids.push(node.id)
        walk(node.children)
      }
    }
    walk(c.tree)
    return ids
  }
  const meshSelected = () => ['primitive', 'recipe', 'model'].includes(c.selected?.kind ?? '')

  /** the editor's keys (scene3d.md, Viewport); never while typing or in a menu */
  function keydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    // a Select's trigger and its open list keep their keys (type-ahead uses letters)
    if (
      target.closest(
        'input, select, textarea, [role="combobox"], [role="listbox"], [role="dialog"], [role="menu"]',
      )
    )
      return
    const mod = IS_MAC ? event.metaKey : event.ctrlKey
    const key = letterKey(event)
    const run = (fn: () => unknown) => {
      event.preventDefault()
      void fn()
    }
    // edit mode's keys first; Tab on the viewport or the editor enters it on one selected
    // mesh node, and otherwise moves the focus (scene3d.md, Phase 2: modelling)
    if (c.editMode?.keydown(event)) return
    if (key === 'tab' && !mod && !event.shiftKey && !event.altKey && meshSelected())
      if (target === event.currentTarget || target.tagName === 'CANVAS')
        return run(() => c.toggleEditMode())
    if (mod) {
      if (key === 'z' && event.shiftKey) run(() => c.redo())
      else if (key === 'z') run(() => c.undo())
      else if (key === 'y') run(() => c.redo())
      else if (key === 'd') run(() => c.duplicate())
      // every node, not the page's text
      else if (key === 'a') run(() => c.select(everyNode()))
      return
    }
    if (event.altKey) return
    // the open timeline's keys (scene3d.md, Timeline): Space, K, comma and full stop
    if (c.timelineOpen && c.timeline && [' ', 'k', ',', '.'].includes(key)) {
      if (c.timeline.state.keydown(event)) return
    }
    const arrows: Record<string, [number, number]> = {
      arrowleft: [-1, 0],
      arrowright: [1, 0],
      arrowup: [0, -1],
      arrowdown: [0, 1],
    }
    // arrows nudge the selection; in the outliner they move between rows
    // Shift: by 1 m, ten snap steps
    if (arrows[key] && c.selection.length && !target.closest('[role="tree"]')) {
      const [dx, dz] = arrows[key]!
      const by = event.shiftKey ? 10 : 1
      return run(() => c.nudge(dx * by, dz * by))
    }
    if (key === 'delete' || key === 'backspace') {
      if (c.selection.length) run(() => c.remove())
    } else if (key === 'q') run(() => c.setTool('select'))
    else if (key === 'w') run(() => c.setTool('move'))
    else if (key === 'e') run(() => c.setTool('rotate'))
    else if (key === 'r') run(() => c.setTool('scale'))
    else if (key === 'f') run(() => c.frameSelection())
    else if (key === 'escape' && c.drawer) run(() => (c.drawer = null))
    else if (key === 'escape' && c.lookingThrough) run(() => c.lookThrough(null))
    else if (key === 'escape' && c.selection.length) run(() => c.select([]))
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="s3-editor"
  class:s3-narrow={narrow}
  bind:this={root}
  tabindex="0"
  role="application"
  aria-label={c.t('editor')}
  bind:clientWidth={width}
  bind:clientHeight={height}
  onkeydown={keydown}
>
  <div class="gladoffice-file-row s3-file-row">
    <FileMenu lang={c.lang} {onOpen} {onSave} {onSaveAs} />
    <QuickAccess
      lang={c.lang}
      canSave={unsaved}
      {canUndo}
      {canRedo}
      {onSave}
      onUndo={() => void c.undo()}
      onRedo={() => void c.redo()}
      separator={false}
    />
    <Toolbar controller={c} {narrow} />
  </div>
  <div class="s3-main">
    <aside
      class="s3-panel s3-left"
      class:s3-open={c.drawer === 'outliner'}
      aria-label={c.t('outliner')}
      hidden={narrow && c.drawer !== 'outliner'}
    >
      <Outliner controller={c} />
    </aside>
    <div class="s3-center">
      <!-- over the viewport's top edge, so the layout does not jump -->
      {#if c.message}
        <div class="s3-message" role="alert">
          <span>{c.message}</span>
          <button type="button" class="s3-link" onclick={() => (c.message = '')}
            >{c.t('dismiss')}</button
          >
        </div>
      {/if}
      <Viewport controller={c} />
      <TimelinePanel controller={c} limit={height} />
    </div>
    <aside
      class="s3-panel s3-right"
      class:s3-open={c.drawer === 'properties'}
      aria-label={c.t('properties')}
      hidden={narrow && c.drawer !== 'properties'}
    >
      <Properties controller={c} />
    </aside>
  </div>
</div>

<style>
  .s3-editor {
    --accent: var(--kind-scene3d-accent, var(--color-btn-primary));
    --accent-dark: var(--kind-scene3d-accent-hover, var(--color-btn-primary-hover));
    --s3-on-accent: var(--kind-scene3d-on-accent, var(--color-btn-primary-text));
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg-content);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    outline: none;
  }
  .s3-file-row {
    display: flex;
    align-items: center;
    gap: 4px;
    border-bottom: 1px solid var(--border);
    background: var(--chrome-bg);
  }
  .s3-message {
    position: absolute;
    top: 0;
    inset-inline: 0;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 8px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
    color: var(--danger);
  }
  .s3-link {
    min-height: 28px;
    padding: 0 8px;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .s3-main {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .s3-center {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .s3-panel {
    flex: none;
    width: 260px;
    overflow: auto;
    background: var(--chrome-bg);
  }
  .s3-left {
    border-inline-end: 1px solid var(--border);
  }
  .s3-right {
    width: 280px;
    border-inline-start: 1px solid var(--border);
  }
  /* under 900 px the panels are drawers over the viewport */
  .s3-narrow .s3-panel {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: 4;
    max-width: 85%;
    box-shadow: var(--shadow-menu);
  }
  .s3-narrow .s3-left {
    inset-inline-start: 0;
  }
  .s3-narrow .s3-right {
    inset-inline-end: 0;
  }
  /* touch: 44 px targets for the editor's controls, menus and dialogs (one block) */
  @media (pointer: coarse) {
    .s3-editor
      :global(
        :is(
          .s3-tool,
          .tl-button,
          .s3-icon-btn,
          .s3-button,
          .s3-link,
          .r3-button,
          [role='menuitem'],
          [role='menuitemradio']
        )
      ) {
      min-width: 44px;
      min-height: 44px;
    }
    .s3-editor
      :global(
        :is(
          .s3-row,
          .s3-input,
          .s3-text-input,
          .s3-select,
          .s3-slider,
          .s3-check,
          .r3-check,
          .color-well
        )
      ) {
      min-height: 44px;
    }
  }
  .s3-editor :global(button:disabled) {
    opacity: var(--disabled-opacity);
  }
</style>
