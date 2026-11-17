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
  import { clock, fitZoom, rulerLabel } from './view'

  /** The Audio editor (docs/spec/audio.md, Editor): File row, toolbar, tracks, transport. */
  let {
    controller,
    title,
    unsaved,
    canUndo,
    canRedo,
    onOpen,
    onSave,
    onSaveAs,
    sounds = false,
  }: {
    controller: AudioController
    /** the file's name: the editor's accessible name */
    title: string
    unsaved: boolean
    canUndo: boolean
    canRedo: boolean
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    /** the Sound effects popover is open at the start (a new tab from Home's count) */
    sounds?: boolean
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
  /** the Sound effects popover: the built-in sounds (docs/spec/audio.md, Sound effects) */
  // svelte-ignore state_referenced_locally
  let soundsOpen = $state(sounds)
  let soundsButton: HTMLButtonElement
  let fitted = false

  const tracks = $derived((void c.version, c.doc.tracks))
  const length = $derived((void c.version, c.doc.length))
  /** the timeline shown: the document and a screen more */
  const span = $derived(Math.max(length, c.rate) + width * c.zoom)

  // the whole sound fits the width when it opens; an empty document shows ten seconds
  $effect(() => {
    if (fitted || !width) return
    fitted = true
    c.zoom = fitZoom(length, c.rate, width)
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
    const steps = [
      0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600,
    ]
    const step = steps.find((s) => (s * c.rate) / zoom >= 80) ?? 3600
    const first = Math.floor(scroll / c.rate / step) * step
    for (let time = first; (time * c.rate - scroll) / zoom < width; time += step) {
      const x = Math.round((time * c.rate - scroll) / zoom)
      ctx.fillRect(x, 12, 1, 12)
      ctx.fillText(rulerLabel(time), x + 3, 10)
    }
  })

  function zoomBy(factor: number, around = c.selection.start) {
    const x = (around - c.scroll) / c.zoom
    // out no further than the whole sound fitting the width
    c.zoom = Math.max(1 / 16, Math.min(c.zoom * factor, fitZoom(length, c.rate, width)))
    c.scroll = Math.max(0, around - x * c.zoom)
  }

  /** Zoom to fit: the whole sound in the width, from its start */
  function zoomFit() {
    c.zoom = fitZoom(length, c.rate, width)
    c.scroll = 0
  }

  /** a click on the ruler places the cursor there (playing goes on from it) */
  function seek(event: PointerEvent) {
    if (event.button !== 0) return
    const end = c.doc.tracks.length ? c.doc.trackEnd(c.selection.track) : 0
    c.cursorTo(Math.max(0, Math.min(end, Math.round(c.scroll + event.offsetX * c.zoom))))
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
    // nothing acts behind an effect's dialog, unless it leaves the waveform free
    if (dialog && !dialog.modeless) return
    if (target.closest('input, select, textarea, [role="dialog"], [role="menu"]')) return
    // Space on a focused button presses it (the browser's own click)
    if (event.key === ' ' && target.closest('button')) return
    const mod = IS_MAC ? event.metaKey : event.ctrlKey
    const key = event.key.toLowerCase()
    const run = (fn: () => void) => {
      event.preventDefault()
      fn()
    }
    const last = () => (c.doc.tracks.length ? c.doc.trackEnd(c.selection.track) : 0)
    const step = Math.max(1, Math.round(10 * c.zoom))
    const shift = event.shiftKey
    if (key === ' ' && !mod) run(() => c.togglePlay())
    else if (key === 'home') run(() => moveBy(() => 0, shift))
    else if (key === 'end') run(() => moveBy(last, shift))
    else if (key === 'arrowleft' && !mod) run(() => moveBy((at) => at - step, shift))
    else if (key === 'arrowright' && !mod) run(() => moveBy((at) => at + step, shift))
    else if (key === 'escape' && c.hasRange)
      run(() => c.select({ ...c.selection, end: c.selection.start }))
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

  /** the end of the selection the keys move; the other one stays */
  let head: number | undefined

  /**
   * The cursor moved by the keys (docs/spec/audio.md, Keys); with Shift the selection
   * grows or shrinks from its moving end. The view follows.
   */
  function moveBy(to: (at: number) => number, extend: boolean) {
    const { start, end, track } = c.selection
    const last = c.doc.tracks.length ? c.doc.trackEnd(track) : 0
    const clamp = (frame: number) => Math.max(0, Math.min(last, frame))
    const moving = head === start || head === end ? head : to(start) < start ? start : end
    const at = clamp(to(moving))
    head = at
    if (extend) {
      const anchor = moving === start ? end : start
      c.select({ track, start: Math.min(anchor, at), end: Math.max(anchor, at) })
    } else c.cursorTo(at)
    const view = width * c.zoom
    if (at < c.scroll || at > c.scroll + view) c.scroll = Math.max(0, at - view / 2)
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

  /** the Sound effects popover closes, the focus back on its button */
  function closeSounds() {
    soundsOpen = false
    soundsButton?.focus()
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
  class="au-editor gladoffice-form"
  tabindex="0"
  role="application"
  aria-label={title}
  bind:this={root}
  onkeydown={keydown}
  onclickcapture={(event) => {
    // a message is about the last command: the next one clears it
    if ((event.target as HTMLElement).closest('button')) c.message = ''
  }}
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
        data-command={`toolbar.${edit.key}`}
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
        data-command="menu.effects"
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
            <button
              type="button"
              role="menuitem"
              tabindex="-1"
              data-command={`effect.${entry.id}`}
              onclick={() => openEffect(entry)}>{t(entry.id)}</button
            >
          {/each}
        </div>
      {/if}
    </div>
    <button
      type="button"
      class="au-button"
      data-command="toolbar.record"
      aria-pressed={c.recording}
      onclick={() => void c.toggleRecord()}>{c.recording ? t('stopRecording') : t('record')}</button
    >
    {#if c.recording}
      <meter class="au-meter" min="0" max="1" value={c.level} aria-label={t('recordingLevel')}
      ></meter>
    {/if}
    <span class="au-sep"></span>
    <button
      type="button"
      class="au-button"
      data-command="toolbar.addTrack"
      onclick={() => c.addTrack()}>{t('addTrack')}</button
    >
    <button
      type="button"
      class="au-button"
      data-command="toolbar.importAudio"
      disabled={c.busy}
      onclick={() => void c.importAudio()}>{t('importAudio')}</button
    >
    <div class="au-menu-wrap">
      <button
        type="button"
        class="au-button"
        aria-haspopup="dialog"
        aria-expanded={soundsOpen}
        disabled={c.busy}
        bind:this={soundsButton}
        onclick={() => (soundsOpen = !soundsOpen)}>{t('soundEffects')}</button
      >
      {#if soundsOpen}
        {#await import('./SoundPicker.svelte') then picker}
          <picker.default controller={c} onclose={closeSounds} />
        {/await}
      {/if}
    </div>
    <span class="au-sep"></span>
    <button type="button" class="au-button" data-command="toolbar.zoomOut" onclick={() => zoomBy(2)}
      >{t('zoomOut')}</button
    >
    <button
      type="button"
      class="au-button"
      data-command="toolbar.zoomIn"
      onclick={() => zoomBy(0.5)}>{t('zoomIn')}</button
    >
    <button type="button" class="au-button" data-command="toolbar.zoomFit" onclick={zoomFit}
      >{t('zoomFit')}</button
    >
    <!-- the live region is there before its first message (shell.md, Long actions) -->
    <span class="au-live" role="status"
      >{#if c.task}<span class="au-status">{c.taskText}</span>{:else if c.busy}<span
          class="au-status">{t('working')}</span
        >{/if}</span
    >
    {#if c.task?.cancel}
      <button
        type="button"
        class="au-button"
        data-command="toolbar.cancelTask"
        onclick={() => c.task?.cancel?.()}>{t('cancel')}</button
      >
    {/if}
    <!-- an effect's dialog says its own -->
    {#if c.message && !dialog}
      <span class="au-status" class:au-error={!c.note} role={c.note ? 'status' : 'alert'}
        >{c.message}</span
      >
    {/if}
  </div>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="au-main" onwheel={wheel}>
    <div class="au-ruler-row">
      <div class="au-corner"></div>
      <div class="au-ruler" bind:clientWidth={width}>
        <!-- a canvas has no role of its own (HTML-AAM): its picture is named as an image -->
        <!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role, a11y_no_noninteractive_element_interactions -->
        <canvas bind:this={ruler} role="img" aria-label={t('ruler')} onpointerdown={seek}></canvas>
      </div>
    </div>
    <div class="au-tracks" role="group" aria-label={t('tracks')}>
      {#each tracks as track (track.id)}
        <Track controller={c} {track} {width} fill={tracks.length === 1} />
      {/each}
    </div>
    <div class="au-ruler-row">
      <div class="au-corner"></div>
      <div
        class="au-hscroll"
        tabindex="-1"
        bind:this={scrollbar}
        onscroll={() => (c.scroll = scrollbar.scrollLeft * c.zoom)}
      >
        <div style:width="{span / c.zoom}px"></div>
      </div>
    </div>
  </div>
  <div class="au-transport" role="toolbar" aria-label={t('transport')}>
    <!-- one button, so the focus stays on it from Play to Pause -->
    <button
      type="button"
      class="au-icon"
      data-command="transport.play"
      aria-label={c.playing ? t('pause') : t('play')}
      title={c.playing ? t('pause') : t('play')}
      onclick={() => c.togglePlay()}><Icon icon={c.playing ? Pause : Play} size={16} /></button
    >
    <button
      type="button"
      class="au-icon"
      data-command="transport.stop"
      aria-label={t('stop')}
      title={t('stop')}
      onclick={() => (c.recording ? void c.toggleRecord() : c.stop())}
      ><Icon icon={Square} size={16} /></button
    >
    <button
      type="button"
      class="au-icon"
      data-command="transport.loop"
      aria-label={t('loop')}
      title={t('loop')}
      aria-pressed={c.loop}
      onclick={() => c.toggleLoop()}><Icon icon={Repeat} size={16} /></button
    >
    <output class="au-time" aria-label={t('time')}
      >{clock(c.recording ? c.elapsed : c.playhead / c.rate)}</output
    >
    <!-- the length and the selection's range (docs/spec/audio.md, Where am I) -->
    <span class="au-span">{t('totalLength', { time: clock(length / c.rate) })}</span>
    {#if c.hasRange}
      <span class="au-span"
        >{t('selectionRange', {
          from: clock(c.selection.start / c.rate),
          to: clock(c.selection.end / c.rate),
          length: clock((c.selection.end - c.selection.start) / c.rate),
        })}</span
      >
    {/if}
  </div>
  <!-- a modeless dialog leaves Effects free: another effect opens its own dialog -->
  {#key dialog}
    {#if dialog}
      <EffectDialog controller={c} effect={dialog} onClose={() => void backToEffects()} />
    {/if}
  {/key}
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
  /* the editor takes the keys; Tab into it shows that it has them (shell.md, Focus) */
  .au-editor:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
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
    /* a menu as the File menu draws it (docs/spec/shell.md, UI consistency): the 1 px
       border keeps the edge visible in dark, 29 px rows */
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .au-menu button {
    padding: 7px 10px;
    border: 0;
    border-radius: 5px;
    background: none;
    color: var(--text);
    text-align: start;
    font: 400 var(--text-md) / normal var(--font-ui);
    cursor: pointer;
  }
  .au-menu button:hover,
  .au-menu button:focus-visible {
    background: var(--hover);
    outline: none;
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
    cursor: pointer;
  }
  .au-tracks {
    flex: 1;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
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
    flex-wrap: wrap;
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
  .au-span {
    margin-inline-start: 8px;
    font-variant-numeric: tabular-nums;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .au-editor :global(.au-button) {
    min-height: 28px;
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
    flex: none;
    place-items: center;
    width: 28px;
    min-width: 28px;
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
  /* touch: every control 44 px (docs/spec/audio.md, Sizes) */
  @media (pointer: coarse) {
    .au-editor :global(.au-button),
    .au-menu button,
    .au-editor :global(input[type='number']) {
      min-height: 44px;
    }
    .au-editor :global(.au-icon) {
      width: 44px;
      min-width: 44px;
      height: 44px;
    }
  }
  /* a phone: the track headers sit above their waveforms (Track.svelte) */
  @media (max-width: 600px) {
    .au-corner {
      display: none;
    }
  }
</style>
