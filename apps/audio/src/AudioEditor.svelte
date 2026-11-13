<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte'
  import { Pause, Play, Repeat, Square } from 'lucide'
  import { IS_MAC } from '@gladoffice/i18n'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { AudioController } from './controller.svelte'
  import EffectDialog from './EffectDialog.svelte'
  import { EFFECTS, type Effect } from './effects'
  import Track from './Track.svelte'

  /** The Audio editor (docs/spec/audio.md, Editor): File row, toolbar, tracks, transport. */
  let {
    controller,
    unsaved,
    canUndo,
    canRedo,
    onOpen,
    onSave,
    onSaveAs,
  }: {
    controller: AudioController
    unsaved: boolean
    canUndo: boolean
    canRedo: boolean
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
  } = $props()

  const c = $derived(controller)
  const t: AudioController['t'] = (key, params) => c.t(key, params)
  let width = $state(0)
  let root: HTMLDivElement
  let ruler: HTMLCanvasElement
  let scrollbar: HTMLDivElement
  let effectsOpen = $state(false)
  let effectsButton: HTMLButtonElement
  let menu = $state<HTMLDivElement>()
  let dialog = $state<Effect>()
  let fitted = false

  const tracks = $derived((void c.version, c.doc.tracks))
  const length = $derived((void c.version, c.doc.length))
  /** the timeline shown: the document and a screen more */
  const span = $derived(Math.max(length, c.rate) + width * c.zoom)

  // the whole sound fits the width when it opens; an empty document shows ten seconds
  $effect(() => {
    if (fitted || !width) return
    fitted = true
    c.zoom = Math.max(1, Math.ceil((length || c.rate * 10) / width))
  })

  $effect(() => {
    if (scrollbar && Math.abs(scrollbar.scrollLeft - c.scroll / c.zoom) > 1)
      scrollbar.scrollLeft = c.scroll / c.zoom
  })

  // the playhead stays in view while playing
  $effect(() => {
    if (c.playing && width && (c.playhead < c.scroll || c.playhead > c.scroll + width * c.zoom))
      c.scroll = Math.max(0, c.playhead - (width * c.zoom) / 10)
  })

  function clock(frame: number): string {
    const seconds = frame / c.rate
    const m = Math.floor(seconds / 60)
    const s = seconds - m * 60
    return `${m}:${s.toFixed(3).padStart(6, '0')}`
  }

  /** the ruler's ticks: the smallest step at least 80 px apart */
  $effect(() => {
    const { zoom, scroll, theme } = c
    void theme
    const ctx = ruler?.getContext('2d')
    if (!ctx || !width) return
    const ratio = window.devicePixelRatio || 1
    const height = 24
    ruler.width = Math.round(width * ratio)
    ruler.height = height * ratio
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const style = getComputedStyle(ruler)
    ctx.fillStyle = style.getPropertyValue('--au-tick').trim()
    ctx.font = `11px ${style.fontFamily}`
    const steps = [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]
    const step = steps.find((s) => (s * c.rate) / zoom >= 80) ?? 600
    const first = Math.floor(scroll / c.rate / step) * step
    for (let time = first; (time * c.rate - scroll) / zoom < width; time += step) {
      const x = Math.round((time * c.rate - scroll) / zoom)
      ctx.fillRect(x, 12, 1, 12)
      const seconds = Math.round(time * 1000) / 1000
      const label = `${Math.floor(seconds / 60)}:${String(+(seconds % 60).toFixed(3)).padStart(2, '0')}`
      ctx.fillText(label, x + 3, 10)
    }
  })

  function zoomBy(factor: number, around = c.selection.start) {
    const x = (around - c.scroll) / c.zoom
    c.zoom = Math.max(1 / 16, Math.min(c.zoom * factor, Math.max(1, span / Math.max(1, width))))
    c.scroll = Math.max(0, around - x * c.zoom)
  }

  function wheel(event: WheelEvent) {
    event.preventDefault()
    if (event.ctrlKey || event.metaKey) {
      const target = event.target as HTMLElement
      const x = target.tagName === 'CANVAS' ? event.offsetX : width / 2
      zoomBy(event.deltaY > 0 ? 1.25 : 0.8, c.scroll + x * c.zoom)
    } else
      c.scroll = Math.max(0, Math.min(span, c.scroll + (event.deltaX || event.deltaY) * c.zoom))
  }

  function keydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    // nothing acts behind an effect's dialog
    if (dialog) return
    if (target.closest('input, select, textarea, [role="dialog"], [role="menu"]')) return
    // Space on a focused button presses it (the browser's own click)
    if (event.key === ' ' && target.closest('button')) return
    const mod = IS_MAC ? event.metaKey : event.ctrlKey
    const key = event.key.toLowerCase()
    const run = (fn: () => void) => {
      event.preventDefault()
      fn()
    }
    if (key === ' ' && !mod) run(() => c.togglePlay())
    else if (key === 'home') run(() => ((c.scroll = 0), c.cursorTo(0)))
    else if (key === 'end') run(() => c.cursorTo(c.doc.trackEnd(c.selection.track)))
    else if (key === 'delete' || key === 'backspace') run(() => c.remove())
    else if (!mod) return
    else if (key === 'a') run(() => c.selectAll())
    else if (key === 'x') run(() => c.cut())
    else if (key === 'c') run(() => c.copy())
    else if (key === 'v') run(() => c.paste())
    else if (key === 'z' && event.shiftKey) run(() => c.redo())
    else if (key === 'z') run(() => c.undo())
    else if (key === 'y') run(() => c.redo())
  }

  /**
   * A command that disables or removes the button it was run from (Cut with the selection
   * gone, Remove track, Apply in a dialog) would drop the focus to the page and with it the
   * editor's keys: it comes back to the editor.
   */
  async function keepFocus(event: MouseEvent) {
    const button = (event.target as HTMLElement).closest('button')
    if (!button) return
    await tick()
    const active = document.activeElement
    const lost = active === button || active === document.body || !active
    if ((button.disabled || !button.isConnected) && lost) root?.focus()
  }

  function openEffect(entry: Effect) {
    effectsOpen = false
    c.message = ''
    dialog = entry
  }

  /** the dialog closed: the keyboard goes back to Effects */
  async function backToEffects() {
    dialog = undefined
    await tick()
    effectsButton?.focus()
  }

  // the menu takes the keyboard when it opens (WAI-ARIA menu button)
  $effect(() => {
    menu?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  })

  function menuKey(event: KeyboardEvent) {
    const items = [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLElement)
    const to = (index: number) => {
      event.preventDefault()
      items.at(index % items.length)?.focus()
    }
    if (event.key === 'ArrowDown') to(at + 1)
    else if (event.key === 'ArrowUp') to(at - 1)
    else if (event.key === 'Home') to(0)
    else if (event.key === 'End') to(-1)
    else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      effectsOpen = false
      effectsButton.focus()
    } else if (event.key === 'Tab') effectsOpen = false
  }

  // a long command (an effect, Join, Import) ends with the focus on the page: back in here
  let wasBusy = false
  $effect(() => {
    const busy = c.busy
    if (wasBusy && !busy && document.activeElement === document.body) root?.focus()
    wasBusy = busy
  })

  $effect(() => {
    if (!effectsOpen) return
    const close = () => (effectsOpen = false)
    const timer = setTimeout(() => window.addEventListener('pointerdown', close, { once: true }))
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointerdown', close)
    }
  })

  const edits = $derived([
    { key: 'cut', run: () => c.cut(), range: true },
    { key: 'copy', run: () => c.copy(), range: true },
    { key: 'paste', run: () => c.paste(), range: false },
    { key: 'delete', run: () => c.remove(), range: true },
    { key: 'trim', run: () => c.trim(), range: true },
    { key: 'split', run: () => c.split(), range: false },
    { key: 'join', run: () => void c.join(), range: false },
    { key: 'silence', run: () => c.silence(), range: true },
  ] as const)
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions, a11y_click_events_have_key_events -->
<div
  class="au-editor"
  tabindex="0"
  role="application"
  bind:this={root}
  onkeydown={keydown}
  onclick={keepFocus}
>
  <div class="gladoffice-file-row au-file-row">
    <FileMenu lang={c.lang} {onOpen} {onSave} {onSaveAs} />
    <QuickAccess
      lang={c.lang}
      canSave={unsaved}
      {canUndo}
      {canRedo}
      {onSave}
      onUndo={() => c.undo()}
      onRedo={() => c.redo()}
      separator={false}
    />
  </div>
  <div class="au-toolbar" role="toolbar" aria-label={t('toolbar')}>
    {#each edits as edit (edit.key)}
      <button
        type="button"
        class="au-button"
        disabled={c.busy ||
          (edit.range && !c.hasRange) ||
          (edit.key === 'paste' && !c.clipboard) ||
          (edit.key === 'split' && !c.canSplit)}
        onclick={edit.run}>{t(edit.key)}</button
      >
    {/each}
    <span class="au-sep"></span>
    <div class="au-menu-wrap">
      <button
        type="button"
        class="au-button"
        aria-haspopup="menu"
        aria-expanded={effectsOpen}
        disabled={c.busy}
        bind:this={effectsButton}
        onclick={() => (effectsOpen = !effectsOpen)}>{t('effects')}</button
      >
      {#if effectsOpen}
        <div
          class="au-menu"
          role="menu"
          tabindex="-1"
          bind:this={menu}
          onkeydown={menuKey}
          onpointerdown={(e) => e.stopPropagation()}
        >
          {#each EFFECTS as entry (entry.id)}
            <button type="button" role="menuitem" tabindex="-1" onclick={() => openEffect(entry)}
              >{t(entry.id)}</button
            >
          {/each}
        </div>
      {/if}
    </div>
    <button
      type="button"
      class="au-button"
      aria-pressed={c.recording}
      onclick={() => void c.toggleRecord()}>{c.recording ? t('stopRecording') : t('record')}</button
    >
    {#if c.recording}
      <meter class="au-meter" min="0" max="1" value={c.level} aria-label={t('recordingLevel')}
      ></meter>
    {/if}
    <span class="au-sep"></span>
    <button type="button" class="au-button" onclick={() => c.addTrack()}>{t('addTrack')}</button>
    <button type="button" class="au-button" disabled={c.busy} onclick={() => void c.importAudio()}
      >{t('importAudio')}</button
    >
    <span class="au-sep"></span>
    <button type="button" class="au-button" onclick={() => zoomBy(2)}>{t('zoomOut')}</button>
    <button type="button" class="au-button" onclick={() => zoomBy(0.5)}>{t('zoomIn')}</button>
    {#if c.busy}<span class="au-status">{t('working')}</span>{/if}
    <!-- an effect's dialog says its own -->
    {#if c.message && !dialog}<span class="au-status au-error" role="alert">{c.message}</span>{/if}
  </div>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="au-main" onwheel={wheel}>
    <div class="au-ruler-row">
      <div class="au-corner"></div>
      <div class="au-ruler" bind:clientWidth={width}>
        <canvas bind:this={ruler} aria-label={t('ruler')}></canvas>
      </div>
    </div>
    <div class="au-tracks" role="group" aria-label={t('tracks')}>
      {#each tracks as track (track.id)}
        <Track controller={c} {track} {width} />
      {/each}
    </div>
    <div class="au-ruler-row">
      <div class="au-corner"></div>
      <div
        class="au-hscroll"
        bind:this={scrollbar}
        onscroll={() => (c.scroll = scrollbar.scrollLeft * c.zoom)}
      >
        <div style:width="{span / c.zoom}px"></div>
      </div>
    </div>
  </div>
  <div class="au-transport">
    <!-- one button, so the focus stays on it from Play to Pause -->
    <button
      type="button"
      class="au-icon"
      aria-label={c.playing ? t('pause') : t('play')}
      title={c.playing ? t('pause') : t('play')}
      onclick={() => c.togglePlay()}><Icon icon={c.playing ? Pause : Play} size={16} /></button
    >
    <button
      type="button"
      class="au-icon"
      aria-label={t('stop')}
      title={t('stop')}
      onclick={() => c.stop()}><Icon icon={Square} size={16} /></button
    >
    <button
      type="button"
      class="au-icon"
      aria-label={t('loop')}
      title={t('loop')}
      aria-pressed={c.loop}
      onclick={() => c.toggleLoop()}><Icon icon={Repeat} size={16} /></button
    >
    <output class="au-time" aria-label={t('time')}>{clock(c.playhead)}</output>
  </div>
  {#if dialog}
    <EffectDialog controller={c} effect={dialog} onClose={() => void backToEffects()} />
  {/if}
</div>

<style>
  .au-editor {
    --accent: var(--kind-audio-accent, var(--color-btn-primary));
    --accent-dark: var(--kind-audio-accent-hover, var(--color-btn-primary-hover));
    --on-accent: var(--kind-audio-on-accent, var(--color-btn-primary-text));
    --au-accent: var(--accent);
    --au-wave: var(--accent);
    --au-playhead: var(--text);
    --au-tick: var(--text-secondary);
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg-content);
    color: var(--text);
    font-family: var(--font-ui);
    outline: none;
  }
  .au-file-row {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .au-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px;
    padding: 4px 8px;
    border-bottom: 1px solid var(--border);
    background: var(--chrome-bg);
  }
  .au-sep {
    width: 1px;
    height: 20px;
    margin: 0 4px;
    background: var(--border);
  }
  .au-menu-wrap {
    position: relative;
  }
  .au-menu {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 5;
    display: grid;
    min-width: 180px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .au-menu button {
    padding: 6px 10px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    text-align: start;
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .au-menu button:hover,
  .au-menu button:focus-visible {
    background: var(--bg-hover);
  }
  .au-meter {
    width: 80px;
  }
  .au-status {
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .au-error {
    color: var(--danger);
  }
  .au-main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .au-ruler-row {
    display: flex;
    flex: none;
  }
  .au-corner {
    width: 200px;
    flex: none;
    border-right: 1px solid var(--border);
  }
  .au-ruler {
    flex: 1;
    min-width: 0;
    height: 24px;
    border-bottom: 1px solid var(--border);
  }
  .au-ruler canvas {
    display: block;
    width: 100%;
    height: 24px;
  }
  .au-tracks {
    flex: 1;
    overflow-y: auto;
  }
  .au-hscroll {
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
  }
  .au-hscroll div {
    height: 1px;
  }
  .au-transport {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px 8px;
    border-top: 1px solid var(--border);
    background: var(--chrome-bg);
  }
  .au-time {
    margin-inline-start: 8px;
    font-variant-numeric: tabular-nums;
    font-size: var(--text-sm);
  }
  .au-editor :global(.au-button) {
    padding: 4px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .au-editor :global(.au-button:hover:not(:disabled):not([aria-pressed='true']):not(.au-primary)) {
    background: var(--bg-hover);
  }
  .au-editor :global(.au-button[aria-pressed='true']),
  .au-editor :global(.au-primary) {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .au-editor :global(.au-button[aria-pressed='true']:hover:not(:disabled)),
  .au-editor :global(.au-primary:hover:not(:disabled)) {
    border-color: var(--accent-dark);
    background: var(--accent-dark);
  }
  .au-editor :global(.au-icon) {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    cursor: pointer;
  }
  .au-editor :global(.au-icon:hover) {
    background: var(--bg-hover);
  }
  .au-editor :global(.au-icon[aria-pressed='true']) {
    border-color: var(--accent);
    color: var(--accent);
  }
  .au-editor :global(button:disabled) {
    opacity: var(--disabled-opacity);
  }
</style>
