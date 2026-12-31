<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'

  /**
   * An effect's dialog, loaded with the first effect opened (docs/spec/audio.md, Budgets),
   * once for every Audio tab of the page
   */
  const effectDialog = lazyPart(() => import('./EffectDialog.svelte'))
</script>

<script lang="ts">
  import { tick } from 'svelte'
  import {
    Circle,
    ClipboardPaste,
    Copy,
    Import,
    ListPlus,
    Maximize2,
    Pause,
    Play,
    Repeat,
    Scissors,
    Square,
    SquareSplitHorizontal,
    Trash2,
    ZoomIn,
    ZoomOut,
  } from 'lucide'
  import type { IconNode } from 'lucide'
  import { IS_MAC, platformShortcuts } from '@gladoffice/i18n'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import { focusFirstRow } from '@gladoffice/ui/svelte/menu'
  import ShortcutsButton from '@gladoffice/ui/svelte/ShortcutsButton.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { letterKey } from '@gladoffice/ui/letter-key'
  import LibraryButton from '@gladoffice/ui/svelte/LibraryButton.svelte'
  import MenuBar, { type MenuBarMenu, type MenuBarRow } from '@gladoffice/ui/svelte/MenuBar.svelte'
  import ToolbarOverflow, { type ToolbarGroup } from '@gladoffice/ui/svelte/ToolbarOverflow.svelte'
  import type { AudioController } from './controller.svelte'
  import { gladsoundAt, scoreAt } from './controller-parts'
  import { EFFECTS, type Effect } from './effects'
  import { uiLang } from './i18n'
  import Track from './Track.svelte'
  import { clock, fitZoom, rulerLabel, seconds } from './view'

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
  } = $props()

  const c = $derived(controller)
  const t: AudioController['t'] = (key, params) => c.t(key, params)
  let width = $state(0)
  let root: HTMLDivElement
  let ruler: HTMLCanvasElement
  let scrollbar: HTMLDivElement
  /** the open menu of the row (Edit, Effects), or null */
  let menuOpen = $state<string | null>(null)
  let dialog = $state<Effect>()
  /** the Sound effects popover: the built-in sounds (docs/spec/audio.md, Sound effects) */
  let soundsOpen = $state(false)
  /** the Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button) */
  let shortcutsOpen = $state(false)
  let fitted = false

  const tracks = $derived((void c.version, c.doc.tracks))
  const length = $derived((void c.version, c.doc.length))
  /** the synthesized sound at the cursor, whose layers show under the tracks */
  const layered = $derived((void c.version, gladsoundAt(c.doc, c.selection)))
  // the transport's words for the tooltip and the name (docs/spec/audio.md, Where am I)
  const totalLength = $derived(t('totalLength', { time: clock(length / c.rate) }))
  const selectionSeconds = $derived(
    t('seconds', { n: seconds(c.selection.start / c.rate, c.selection.end / c.rate, c.lang) }),
  )
  const selectionTip = $derived(
    t('selectionTip', {
      from: clock(c.selection.start / c.rate),
      to: clock(c.selection.end / c.rate),
      length: selectionSeconds,
    }),
  )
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
    const key = letterKey(event)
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
    else if (key === '?' && !mod) run(() => (shortcutsOpen = true))
    else if (key === 'a' && mod) run(() => c.selectAll())
    // the edits wait for a step that runs, as their buttons do
    else if (c.busy) return
    else if (key === 'delete' || key === 'backspace') run(() => c.remove())
    else if (!mod) return
    else if (key === 'b') run(() => c.addLabel())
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
    root?.querySelector<HTMLElement>('[data-au-sounds]')?.focus()
  }

  async function openEffect(entry: Effect) {
    menuOpen = null
    c.message = ''
    if (!effectDialog.component) {
      // the dialog's code comes with the first effect: Working… meanwhile, Effects disabled;
      // a failed load says why in the toolbar, as a failed Preview does
      c.busy = true
      try {
        await effectDialog.load()
      } catch (error) {
        c.message = error instanceof Error ? error.message : String(error)
        return
      } finally {
        c.busy = false
      }
    }
    dialog = entry
  }

  /** the dialog closed: the keyboard goes back to Effects (to the editor while it is folded) */
  async function backToEffects() {
    dialog = undefined
    await tick()
    const effects = root?.querySelector<HTMLElement>('[data-au-effects]')
    if (effects && !effects.closest('[hidden]')) effects.focus()
    else root?.focus()
  }

  // a menu takes the keyboard when it opens (WAI-ARIA menu button)
  $effect(() => {
    if (menuOpen) focusFirstRow(root?.querySelector<HTMLElement>('.au-menus'))
  })

  // a long command (an effect, Join, Import) ends with the focus on the page: back in here
  let wasBusy = false
  $effect(() => {
    const busy = c.busy
    if (wasBusy && !busy && document.activeElement === document.body) root?.focus()
    wasBusy = busy
  })

  /** a shortcut in ⌘ notation, shown for the platform */
  const keys = (shortcut: string) => platformShortcuts(shortcut, uiLang(c.lang))
  /** a tool button's tooltip: its name, and its shortcut if it has one */
  const tip = (key: Parameters<typeof t>[0], shortcut?: string) =>
    shortcut ? `${t(key)} (${keys(shortcut)})` : t(key)

  const rangeOff = $derived(c.busy || !c.hasRange)
  const edits = $derived([
    { key: 'cut', run: () => c.cut(), off: rangeOff, shortcut: '⌘X', icon: Scissors },
    { key: 'copy', run: () => c.copy(), off: rangeOff, shortcut: '⌘C', icon: Copy },
    {
      key: 'paste',
      run: () => c.paste(),
      off: c.busy || !c.clipboard,
      shortcut: '⌘V',
      icon: ClipboardPaste,
    },
    { key: 'delete', run: () => c.remove(), off: rangeOff, shortcut: '⌦', icon: Trash2 },
    { key: 'trim', run: () => c.trim(), off: rangeOff },
    {
      key: 'split',
      run: () => c.split(),
      off: c.busy || !c.canSplit,
      icon: SquareSplitHorizontal,
    },
    { key: 'join', run: () => void c.join(), off: c.busy },
    { key: 'silence', run: () => c.silence(), off: rangeOff },
  ] as const)

  /** the edits with an icon are tool buttons too */
  const editIcons = $derived(edits.filter((edit) => 'icon' in edit))
  const editEntry = (edit: (typeof edits)[number]): MenuBarRow => ({
    label: t(edit.key),
    shortcut: 'shortcut' in edit ? keys(edit.shortcut) : undefined,
    disabled: edit.off,
    command: `toolbar.${edit.key}`,
    run: edit.run,
  })
  /** Edit: every edit command, with its shortcut; the clipboard ones first */
  const editEntries = (): MenuBarRow[] => [
    ...edits.slice(0, 4).map(editEntry),
    'separator',
    ...edits.slice(4).map(editEntry),
    'separator',
    ...speechEntries(),
    ...scoreEntries(),
    // the labels (docs/spec/audio.md, Labels)
    {
      label: t('addLabel'),
      shortcut: keys('⌘B'),
      disabled: c.busy,
      command: 'toolbar.addLabel',
      run: () => c.addLabel(),
    },
    {
      label: t('exportLabels'),
      disabled: c.busy || !c.labels.some((l) => l.end > l.at),
      command: 'toolbar.exportLabels',
      run: () => void c.exportLabels?.(),
    },
  ]
  /** Effects: each opens its dialog; none while a command runs */
  const effectEntries = (): MenuBarRow[] =>
    EFFECTS.map((entry) => ({
      label: t(entry.id),
      disabled: c.busy,
      command: `effect.${entry.id}`,
      run: () => void openEffect(entry),
    }))
  /** Edit's row of a score, with the cursor on it (docs/spec/audio.md, Score tracks) */
  const scoreEntries = (): MenuBarRow[] =>
    c.openLinked && scoreAt(c.doc, c.selection)
      ? [
          {
            label: t('editScore'),
            disabled: c.busy,
            command: 'edit.score',
            run: () => void c.editScore(),
          },
        ]
      : []
  /** Edit's speech rows, above the labels (docs/spec/tts.md, 8; stt.md, 10), loaded on click */
  const speechEntries = (): MenuBarRow[] => [
    {
      label: t('insertSpeech'),
      disabled: c.busy,
      command: 'insert.speech',
      run: () => void import('./insert-speech').then((m) => m.insertSpeech(c, root)),
    },
    {
      label: t('transcribeSpeech'),
      disabled: c.busy || !c.doc.length,
      command: 'edit.transcribe',
      run: () => void import('./transcribe').then((m) => m.transcribe(c, root)),
    },
  ]
  const record = () => ({
    label: c.recording ? t('stopRecording') : t('record'),
    command: 'toolbar.record',
    disabled: c.recordWaits,
    run: () => void c.toggleRecord(),
  })
  const zooms = [
    { key: 'zoomOut', run: () => zoomBy(2), icon: ZoomOut },
    { key: 'zoomIn', run: () => zoomBy(0.5), icon: ZoomIn },
    { key: 'zoomFit', run: zoomFit, icon: Maximize2 },
  ] as const

  /** the row's menus: Edit and Effects */
  const rowMenus = (): MenuBarMenu[] => [
    { id: 'edit', label: t('edit'), entries: editEntries, data: 'au-edit', command: 'menu.edit' },
    {
      id: 'effects',
      label: t('effects'),
      entries: effectEntries,
      data: 'au-effects',
      command: 'menu.effects',
    },
  ]

  /** the row's groups after Sound effects, in order: the trailing ones fold into More */
  const groups: ToolbarGroup[] = [
    {
      id: 'menus',
      content: menus,
      items: () => [...editEntries(), 'separator', ...effectEntries()],
    },
    {
      id: 'edit',
      content: editTools,
      items: () => editIcons.map(editEntry),
    },
    { id: 'record', content: recordTool, items: () => [record()] },
    {
      id: 'tracks',
      content: trackTools,
      items: () => [
        { label: t('addTrack'), command: 'toolbar.addTrack', run: () => c.addTrack() },
        {
          label: t('importAudio'),
          command: 'toolbar.importAudio',
          disabled: c.busy,
          run: () => void c.importAudio(),
        },
      ],
    },
    {
      id: 'zoom',
      content: zoomTools,
      items: () => [
        { label: t('shortcuts'), command: 'shortcuts.list', run: () => (shortcutsOpen = true) },
        ...zooms.map((zoom) => ({
          label: t(zoom.key),
          command: `toolbar.${zoom.key}`,
          run: zoom.run,
        })),
      ],
    },
  ]
</script>

<!-- a speaker sending out sound, in the stroked 24-unit family of Music's library icon -->
{#snippet soundsIcon()}
  <path d="M4 9.5h3l5-4v13l-5-4H4z" /><path d="M16 9.5a3.5 3.5 0 0 1 0 5" /><path
    d="M18.5 7a7 7 0 0 1 0 10"
  />
{/snippet}

<!-- Edit and Effects: commands with no obvious icon, and the effects' list -->
{#snippet menus()}
  <div
    class="au-menus"
    onfocusout={(event) => {
      // Tab out of a menu closes it; focus moving to the editor around it, or to nothing, is
      // Safari's press on an item, whose click must still land (MenuBar closes the menu on a
      // press outside)
      const to = event.relatedTarget as Node | null
      const menus = event.currentTarget
      if (to && !menus.contains(to) && !to.contains(menus)) menuOpen = null
    }}
  >
    <MenuBar label={t('toolbar')} bind:open={menuOpen} menus={rowMenus()} />
  </div>
{/snippet}

{#snippet tool(
  command: string,
  label: string,
  title: string,
  icon: IconNode,
  run: () => void,
  disabled = false,
)}
  <button
    type="button"
    class="gladoffice-tool-button"
    data-command={command}
    aria-label={label}
    {title}
    {disabled}
    onclick={run}><Icon {icon} size={16} /></button
  >
{/snippet}

{#snippet editTools()}
  {#each editIcons as edit (edit.key)}
    {@render tool(
      `toolbar.${edit.key}`,
      t(edit.key),
      tip(edit.key, 'shortcut' in edit ? edit.shortcut : undefined),
      edit.icon,
      edit.run,
      edit.off,
    )}
  {/each}
{/snippet}

{#snippet recordTool()}
  <button
    type="button"
    class="gladoffice-tool-button au-record"
    data-command={record().command}
    aria-label={record().label}
    title={record().label}
    aria-pressed={c.recording}
    aria-disabled={c.recordWaits || undefined}
    onclick={record().run}><Icon icon={Circle} size={16} /></button
  >
  {#if c.recording}
    <meter class="au-meter" min="0" max="1" value={c.level} aria-label={t('recordingLevel')}
    ></meter>
  {/if}
{/snippet}

{#snippet trackTools()}
  {@render tool('toolbar.addTrack', t('addTrack'), t('addTrack'), ListPlus, () => c.addTrack())}
  {@render tool(
    'toolbar.importAudio',
    t('importAudio'),
    t('importAudio'),
    Import,
    () => void c.importAudio(),
    c.busy,
  )}
{/snippet}

{#snippet zoomTools()}
  <!-- the last control before Zoom out (docs/spec/editors.md, Keyboard shortcuts button) -->
  <ShortcutsButton
    label={t('shortcuts')}
    class="gladoffice-tool-button"
    onclick={() => (shortcutsOpen = true)}
  />
  {#each zooms as zoom (zoom.key)}
    {@render tool(`toolbar.${zoom.key}`, t(zoom.key), t(zoom.key), zoom.icon, zoom.run)}
  {/each}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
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
  <!-- one row: File, Quick access, Sound effects, then the toolbar (docs/spec/audio.md, Editor) -->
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
      search={() =>
        import('./command-search').then((m) =>
          m.source({ root: () => root, controller: () => c, menus: rowMenus }),
        )}
    />
    <div class="au-sounds-wrap">
      <LibraryButton
        label={t('soundEffects')}
        tooltip={t('soundEffects')}
        icon={soundsIcon}
        disabled={c.busy}
        data="au-sounds"
        command="toolbar.sound-effects"
        popup="dialog"
        expanded={soundsOpen}
        onclick={() => (soundsOpen = !soundsOpen)}
      />
      {#if soundsOpen}
        {#await import('./SoundPicker.svelte') then picker}
          <picker.default controller={c} onclose={closeSounds} />
        {/await}
      {/if}
    </div>
    <ToolbarOverflow {groups} label={t('toolbar')} moreLabel={t('more')} />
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
      <span class="au-status au-message" class:au-error={!c.note} role={c.note ? 'status' : 'alert'}
        >{c.message}</span
      >
    {/if}
  </div>
  <!-- the transport: its own row above the tracks, never folded into More (docs/spec/audio.md,
       Editor); the buttons take the shared toolbar look, as Music's transport does -->
  <div class="au-transport" role="toolbar" aria-label={t('transport')}>
    <!-- one button, so the focus stays on it from Play to Pause -->
    <button
      type="button"
      class="gladoffice-tool-button"
      data-command="transport.play"
      aria-label={c.playing ? t('pause') : t('play')}
      title={c.playing ? t('pause') : t('play')}
      onclick={() => c.togglePlay()}><Icon icon={c.playing ? Pause : Play} size={16} /></button
    >
    <button
      type="button"
      class="gladoffice-tool-button"
      data-command="transport.stop"
      aria-label={t('stop')}
      title={t('stop')}
      onclick={() => (c.recording ? void c.toggleRecord() : c.stop())}
      ><Icon icon={Square} size={16} /></button
    >
    <button
      type="button"
      class="gladoffice-tool-button"
      data-command="transport.loop"
      aria-label={t('loop')}
      title={t('loop')}
      aria-pressed={c.loop}
      onclick={() => c.toggleLoop()}><Icon icon={Repeat} size={16} /></button
    >
    <!-- "position / length", left to right in every language (as Music's clock); the full
         words are the tooltip and the name (Where am I) -->
    <span class="au-clock" dir="ltr">
      <output class="au-time" aria-label={t('time')} title={t('time')}
        >{clock(c.recording ? c.elapsed : c.playhead / c.rate)}</output
      >
      <span class="au-length" title={totalLength}
        ><span aria-hidden="true">/ {clock(length / c.rate)}</span><span class="visually-hidden"
          >{totalLength}</span
        ></span
      >
    </span>
    {#if c.hasRange}
      <!-- read as shown, in the translated words; the tooltip spells it out -->
      <span class="au-selection" title={selectionTip}
        >{t('selectionRange', {
          from: clock(c.selection.start / c.rate),
          to: clock(c.selection.end / c.rate),
          length: selectionSeconds,
        })}</span
      >
    {/if}
  </div>
  <div class="au-main" onwheel={wheel}>
    <div class="au-ruler-row">
      <div class="au-corner"></div>
      <div class="au-ruler" bind:clientWidth={width}>
        <!-- a canvas has no role of its own (HTML-AAM): its picture is named as an image -->
        <!-- svelte-ignore a11y_no_interactive_element_to_noninteractive_role -->
        <canvas bind:this={ruler} role="img" aria-label={t('ruler')} onpointerdown={seek}></canvas>
      </div>
    </div>
    {#if c.labels.length}
      {#await import('./LabelStrip.svelte') then { default: LabelStrip }}
        <LabelStrip controller={c} {width} />
      {/await}
    {/if}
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
  {#if layered}
    {#await import('./SoundLayers.svelte') then { default: SoundLayers }}
      <SoundLayers controller={c} source={layered} />
    {/await}
  {/if}
  <!-- a modeless dialog leaves Effects free: another effect opens its own dialog -->
  {#key dialog}
    {#if dialog && effectDialog.component}
      <effectDialog.component controller={c} effect={dialog} onClose={() => void backToEffects()} />
    {/if}
  {/key}
</div>
<!-- outside the editor, so its keys do not act behind the list -->
{#if shortcutsOpen}
  {#await import('./ShortcutsList.svelte') then { default: ShortcutsList }}
    <ShortcutsList controller={c} onClose={() => (shortcutsOpen = false)} />
  {/await}
{/if}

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
  /* one row that never wraps: the toolbar folds its trailing groups into More instead */
  .au-file-row {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  /* the shared button in the toolbar's own button size and colour, whichever stylesheet loads last */
  .au-file-row :global(.gladoffice-shortcuts-button.gladoffice-tool-button) {
    width: var(--control-height);
    height: var(--control-height);
    border-radius: var(--radius-md);
    color: var(--text-secondary);
  }
  .au-sounds-wrap {
    position: relative;
    display: flex;
    flex: none;
    /* the library button takes the row's font (LibraryButton: font inherit) */
    font: 400 var(--text-md) / normal var(--font-ui);
  }
  .au-meter {
    width: 80px;
  }
  .au-status {
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  /* the status and a message take what the toolbar leaves, cut short at the end */
  .au-live,
  .au-message {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
    direction: ltr;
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
  /* time runs left to right in every language: a right-to-left box scrolls from 0 down */
  .au-hscroll {
    direction: ltr;
    flex: 1;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
  }
  .au-hscroll div {
    height: 1px;
  }
  /* one line at every width: the selection cuts short, the buttons and the time never */
  .au-transport {
    display: flex;
    flex: none;
    flex-wrap: nowrap;
    align-items: center;
    gap: 4px;
    min-width: 0;
    padding: 4px 8px;
    border-bottom: 1px solid var(--border);
    background: var(--chrome-bg);
    /* its own width decides when " / length" gives way (below) */
    container-type: inline-size;
  }
  /* too narrow for "1:00:00.000 / 2:00:00.000" beside three 44 px buttons: the length goes
     first and the position stays */
  @container (max-width: 400px) {
    .au-length {
      display: none;
    }
  }
  .au-clock {
    flex: none;
    margin-inline-start: 8px;
    font-variant-numeric: tabular-nums;
    font-size: var(--text-sm);
    white-space: nowrap;
  }
  .au-length {
    color: var(--text-secondary);
  }
  .au-selection {
    flex: 0 1 auto;
    min-width: 0;
    margin-inline-start: auto;
    padding-inline-start: 8px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
  .au-editor :global(.au-button:hover:not(:disabled):not([aria-pressed='true'])) {
    background: var(--bg-hover);
  }
  .au-editor :global(.au-button[aria-pressed='true']) {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .au-editor :global(.au-button[aria-pressed='true']:hover:not(:disabled)) {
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
    .au-editor :global(.gladoffice-dialog-actions button),
    .au-editor :global(input[type='number']) {
      min-height: 44px;
    }
    .au-editor :global(.au-icon),
    .au-transport .gladoffice-tool-button {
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
