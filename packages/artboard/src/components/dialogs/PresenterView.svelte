<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { mount, unmount, untrack } from 'svelte'
  import { ChevronLeft, ChevronRight, MonitorOff, Minus, PenLine, Plus, Pointer, X } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import { pageHeight, showOrder, stepShown } from '../../utils/pages'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import AudienceSlide from './AudienceSlide.svelte'
  import InkLayer from '../show/InkLayer.svelte'
  import { ShowTools } from '../show/tools.svelte'

  /**
   * Presenter view: this window shows the current slide, the next one, the speaker
   * notes and the time; the audience sees the slides in a window of their own (drag it
   * to the projector, F for full screen). Pages turn whole; click builds play in Present.
   */
  /** a custom show plays only its slides, in its order */
  const order = untrack(() => showOrder(editor.doc, ui.customShow))
  const show = $state({
    doc: untrack(() => editor.doc),
    index: order?.[0] ?? untrack(() => editor.pageIndex),
  })
  $effect(() => () => {
    ui.customShow = null
  })
  const count = $derived(show.doc.pages.length)
  const page = $derived(show.doc.pages[show.index]!)
  /** the next and previous slides the talk shows (hidden ones are skipped) */
  const nextIndex = $derived(stepShown(show.doc.pages, show.index, 1, order))
  const prevIndex = $derived(stepShown(show.doc.pages, show.index, -1, order))
  const next = $derived(nextIndex === show.index ? undefined : show.doc.pages[nextIndex])
  /** the talk's time: what ran before a pause, plus the run since */
  let banked = 0
  let since: number | null = Date.now()
  let elapsed = $state(0)
  let now = $state(Date.now())
  let timerPaused = $state(false)
  const toggleTimer = () => {
    if (since === null) since = Date.now()
    else {
      banked += Date.now() - since
      since = null
    }
    timerPaused = since === null
  }
  const restartTimer = () => {
    banked = 0
    since = timerPaused ? null : Date.now()
    elapsed = 0
  }
  let notesSize = $state(20)
  let box = $state({ w: 0, h: 0 })
  let root: HTMLElement
  /** the pen, the laser and the blank screen: drawn here, shown to the audience */
  const tools = new ShowTools()

  const go = (i: number) => (show.index = Math.max(0, Math.min(count - 1, i)))
  const end = () => {
    ui.presenter = false
    ui.customShow = null
    editor.setPageIndex(show.index)
  }
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest?.('button') && (e.key === ' ' || e.key === 'Enter'))
      return
    if (tools.key(e, page.id)) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(e.key)) go(nextIndex)
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) go(prevIndex)
    else if (e.key === 'Home') go(stepShown(show.doc.pages, -1, 1, order))
    else if (e.key === 'End') go(stepShown(show.doc.pages, show.doc.pages.length, -1, order))
    else if (e.key === 'Escape') end()
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const fit = (width: number, height: number, w: number, h: number) =>
    Math.max(0.01, Math.min(w / width, h / height))
  const clock = (ms: number) => {
    const s = Math.floor(ms / 1000)
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  }

  // the audience window: the document's styles and fonts, and the current slide
  $effect(() => {
    const win = window.open('', 'gladoffice-audience', 'popup=yes,width=1280,height=720')
    if (!win) {
      toast(t('Allow pop-ups to show the slides to your audience'))
      return
    }
    const mirror = () => {
      win.document.head.replaceChildren(
        ...[...document.querySelectorAll('style, link[rel="stylesheet"]')].map((n) =>
          win.document.importNode(n, true),
        ),
      )
      win.document.title = show.doc.name
    }
    mirror()
    // fonts the slides need arrive later as new @font-face rules
    const watch = new MutationObserver(mirror)
    watch.observe(document.head, { childList: true, subtree: true, characterData: true })
    win.document.body.style.margin = '0'
    const app = mount(AudienceSlide, {
      target: win.document.body,
      props: { show, win, onKey, tools },
    })
    const closed = () => end()
    win.addEventListener('pagehide', closed)
    return () => {
      win.removeEventListener('pagehide', closed)
      watch.disconnect()
      void unmount(app)
      win.close()
    }
  })

  $effect(() => {
    since = Date.now()
    const timer = setInterval(() => {
      now = Date.now()
      elapsed = banked + (since === null ? 0 : now - since)
    }, 1000)
    window.addEventListener('keydown', onKey, true)
    root.focus()
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', onKey, true)
    }
  })
</script>

<div
  bind:this={root}
  data-presenter
  role="dialog"
  aria-modal="true"
  aria-label={t('Presenter view')}
  tabindex="-1"
  class="fixed inset-0 z-[95] flex flex-col bg-ink-950 text-ink-50 outline-none"
>
  <div class="flex h-12 shrink-0 items-center gap-4 border-b border-ink-800 px-4 text-sm">
    <span class="font-semibold">{t('Slide {n} of {count}', { n: show.index + 1, count })}</span>
    <span class="tabular-nums text-ink-300" aria-label={t('Elapsed time')}>{clock(elapsed)}</span>
    <button
      type="button"
      data-timer-pause
      aria-pressed={timerPaused}
      onclick={toggleTimer}
      class="rounded px-2 py-1 text-xs text-ink-300 hover:bg-ink-800"
      >{timerPaused ? t('Resume timer') : t('Pause timer')}</button
    >
    <button
      type="button"
      onclick={restartTimer}
      class="rounded px-2 py-1 text-xs text-ink-300 hover:bg-ink-800">{t('Restart timer')}</button
    >
    <span class="tabular-nums text-ink-400" aria-label={t('Time')} data-clock
      >{new Date(now).toLocaleTimeString(locale.current, {
        hour: '2-digit',
        minute: '2-digit',
      })}</span
    >
    <div class="ms-auto flex items-center gap-1" role="toolbar" aria-label={t('Slide show tools')}>
      <button
        type="button"
        aria-label={t('Pen')}
        title={t('Pen (Ctrl+P)')}
        aria-pressed={tools.tool === 'pen'}
        onclick={() => tools.use('pen')}
        class="rounded p-1.5 hover:bg-ink-800 {tools.tool === 'pen' ? 'bg-ink-700' : ''}"
        ><Icon icon={PenLine} size={16} /></button
      >
      <button
        type="button"
        aria-label={t('Laser pointer')}
        title={t('Laser pointer (Ctrl+L)')}
        aria-pressed={tools.tool === 'laser'}
        onclick={() => tools.use('laser')}
        class="rounded p-1.5 hover:bg-ink-800 {tools.tool === 'laser' ? 'bg-ink-700' : ''}"
        ><Icon icon={Pointer} size={16} /></button
      >
      <button
        type="button"
        aria-label={t('Black screen')}
        title={t('Black screen (B)')}
        aria-pressed={tools.screen === 'black'}
        onclick={() => tools.toggleScreen('black')}
        class="rounded p-1.5 hover:bg-ink-800 {tools.screen === 'black' ? 'bg-ink-700' : ''}"
        ><Icon icon={MonitorOff} size={16} /></button
      >
    </div>
    <button
      type="button"
      onclick={end}
      class="flex items-center gap-1.5 rounded-lg bg-danger px-3 py-1.5 text-xs font-semibold text-on-brand hover:bg-danger/90"
    >
      <Icon icon={X} size={14} />
      {t('End show')}
    </button>
  </div>

  <div class="grid min-h-0 flex-1 grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4 p-4">
    <div
      class="flex min-h-0 items-center justify-center"
      bind:clientWidth={box.w}
      bind:clientHeight={box.h}
    >
      {#if box.w}
        {@const height = pageHeight(show.doc, page)}
        {@const scale = fit(show.doc.width, height, box.w, box.h)}
        <div
          class="relative overflow-hidden rounded shadow-2xl"
          data-presenter-slide
          style:width="{show.doc.width * scale}px"
          style:height="{height * scale}px"
        >
          <div style:transform="scale({scale})" style:transform-origin="top left">
            <PageRenderer {page} width={show.doc.width} {height} number={show.index + 1} />
          </div>
          <InkLayer {tools} page={page.id} width={show.doc.width} {height} interactive />
          {#if tools.screen !== 'none'}
            <div
              data-show-screen={tools.screen}
              class="absolute inset-0 opacity-80 {tools.screen === 'black'
                ? 'bg-show'
                : 'bg-show-white'}"
            ></div>
          {/if}
        </div>
      {/if}
    </div>

    <div class="flex min-h-0 flex-col gap-3">
      <div data-next-slide class="shrink-0">
        <div class="mb-1 text-xs font-semibold text-ink-400">{t('Next slide')}</div>
        {#if next}
          {@const height = pageHeight(show.doc, next)}
          {@const scale = 260 / show.doc.width}
          <div
            class="overflow-hidden rounded"
            style:width="260px"
            style:height="{height * scale}px"
          >
            <div style:transform="scale({scale})" style:transform-origin="top left">
              <PageRenderer page={next} width={show.doc.width} {height} number={nextIndex + 1} />
            </div>
          </div>
        {:else}
          <div class="text-sm text-ink-400">{t('End of slides')}</div>
        {/if}
      </div>
      <div class="flex items-center gap-1 text-xs text-ink-400">
        <span class="font-semibold">{t('Speaker notes')}</span>
        <button
          type="button"
          aria-label={t('Smaller text')}
          title={t('Smaller text')}
          onclick={() => (notesSize = Math.max(12, notesSize - 2))}
          class="ms-auto rounded p-1 hover:bg-ink-800"><Icon icon={Minus} size={12} /></button
        >
        <button
          type="button"
          aria-label={t('Larger text')}
          title={t('Larger text')}
          onclick={() => (notesSize = Math.min(48, notesSize + 2))}
          class="rounded p-1 hover:bg-ink-800"><Icon icon={Plus} size={12} /></button
        >
      </div>
      <div
        class="oab-scroll min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-lg bg-ink-900 p-4 leading-relaxed"
        style:font-size="{notesSize}px"
      >
        {page.notes || t('No notes for this slide')}
      </div>
      <div class="flex shrink-0 justify-center gap-2">
        <button
          type="button"
          aria-label={t('Previous page')}
          disabled={prevIndex === show.index}
          onclick={() => go(prevIndex)}
          class="flex h-10 w-14 items-center justify-center rounded-lg bg-ink-800 hover:bg-ink-700 disabled:opacity-40"
          ><Icon icon={ChevronLeft} size={18} /></button
        >
        <button
          type="button"
          aria-label={t('Next page')}
          disabled={nextIndex === show.index}
          onclick={() => go(nextIndex)}
          class="flex h-10 w-14 items-center justify-center rounded-lg bg-ink-800 hover:bg-ink-700 disabled:opacity-40"
          ><Icon icon={ChevronRight} size={18} /></button
        >
      </div>
    </div>
  </div>
  <!-- every slide: click one to show it -->
  <div
    class="oab-scroll flex shrink-0 gap-2 overflow-x-auto border-t border-ink-800 px-4 py-2"
    data-filmstrip
    role="toolbar"
    aria-label={t('Slides')}
  >
    {#each show.doc.pages as p, i (p.id)}
      <button
        type="button"
        aria-label={t('Slide {n} of {count}', { n: i + 1, count })}
        aria-current={i === show.index}
        onclick={() => go(i)}
        class="shrink-0 rounded outline-offset-2 {i === show.index
          ? 'outline outline-2 outline-brand-400'
          : 'opacity-70 hover:opacity-100'} {p.hidden ? 'opacity-40' : ''}"
      >
        <PageThumbnail
          page={p}
          width={show.doc.width}
          height={pageHeight(show.doc, p)}
          targetWidth={96}
          number={i + 1}
        />
      </button>
    {/each}
  </div>
</div>
