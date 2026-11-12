<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { mount, unmount, untrack } from 'svelte'
  import { ChevronLeft, ChevronRight, Minus, Plus, Volume2, VolumeX, X } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import { ANIMATION_CSS } from '../../animation/keyframes'
  import { policyMotionLevel } from '../../animation/reduce'
  import { createSoundPlayer, type AudioLike } from '../../sound/player'
  import { documentSounds, nearSounds } from '../../sound/sounds'
  import { pageHeight, showOrder, stepShown } from '../../utils/pages'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import AudienceSlide from './AudienceSlide.svelte'
  import InkLayer from '../show/InkLayer.svelte'
  import { ShowTools, showMove } from '../show/tools.svelte'
  import ShowToolButtons from '../show/ShowToolButtons.svelte'
  import ShowSlide from '../show/ShowSlide.svelte'
  import { showSession, showSounds, showTimeline, soundWindow, type ShowStep } from '../show/stage'

  /**
   * Presenter view: this window shows the current slide, the next one, the speaker
   * notes and the time; the audience sees the slides in a window of their own (drag it
   * to the projector, F for full screen). Both windows play each page's transition and
   * builds together; the sounds play once, in the audience's window while it is open.
   */
  /** a custom show plays only its slides, in its order */
  const order = untrack(() => showOrder(editor.doc, ui.customShow))
  const show = $state<ShowStep>({
    doc: untrack(() => editor.doc),
    index: order?.[0] ?? untrack(() => editor.pageIndex),
    nav: 'forward',
    clicks: 0,
  })
  /** the motion level, read when the show starts (docs/spec/motion.md, 1.5 and 9.26) */
  const motion = policyMotionLevel(untrack(() => editor.doc.motion?.policy))
  const showNumber = ++showSession.count
  $effect(() => () => {
    ui.customShow = null
  })
  const count = $derived(show.doc.pages.length)
  const page = $derived(show.doc.pages[show.index]!)
  /** the next and previous slides the talk shows (hidden ones are skipped) */
  const nextIndex = $derived(stepShown(show.doc.pages, show.index, 1, order))
  const prevIndex = $derived(stepShown(show.doc.pages, show.index, -1, order))
  const next = $derived(nextIndex === show.index ? undefined : show.doc.pages[nextIndex])
  const timeline = $derived(showTimeline(show.doc, page, motion))
  const height = $derived(pageHeight(show.doc, page))

  /** the audience's window while it is open: it plays the sounds, this one stays silent */
  let audience = $state.raw<Window | null>(null)
  const sounds = createSoundPlayer({
    context: () =>
      new (soundWindow(audience, window) as Window & typeof globalThis).AudioContext() as AudioLike,
  })
  let muted = $state(showSession.muted)
  sounds.muted = showSession.muted
  const toggleMute = () => {
    muted = !muted
    showSession.muted = muted
    sounds.muted = muted
    if (!muted) sounds.prepare(nearSounds(show.doc, show.index))
  }
  const soundByKey = $derived(documentSounds(show.doc))
  const effects = showSounds(sounds, motion, () => soundByKey)
  /** a page comes in: going forward, its own sound and its automatic steps' sounds */
  const arrive = () => {
    effects.quiet()
    clearTimeout(advance)
    appeared = Date.now()
    if (show.nav !== 'forward') return
    sounds.play(page.transitionSound)
    effects.steps(timeline.auto)
  }
  /** Advance Slide › After: counted from when the page appeared, once its automatic steps played */
  let advance: ReturnType<typeof setTimeout> | undefined
  let appeared = Date.now()
  const played = () => {
    const wait = page.advanceAfter
    const shown = show.index
    clearTimeout(advance)
    if (wait === undefined) return
    const tick = (ms: number) => {
      advance = setTimeout(() => {
        if (show.index !== shown) return
        if (tools.tool !== 'arrow' || tools.screen !== 'none') return tick(wait)
        const clicks = show.clicks
        forward()
        // still on this slide (a build played): wait again
        if (show.index === shown && show.clicks !== clicks) tick(wait)
      }, ms)
    }
    tick(Math.max(0, wait - (Date.now() - appeared)))
  }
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

  const go = (i: number, how: ShowStep['nav'] = i < show.index ? 'back' : 'forward') => {
    const to = Math.max(0, Math.min(count - 1, i))
    if (to === show.index) return
    show.nav = how
    show.clicks = 0
    show.index = to
    arrive()
  }
  /** the next click build in both windows, or the next page once the builds are used up */
  const forward = () => {
    if (show.nav === 'forward' && show.clicks < timeline.clicks.length) {
      effects.steps(timeline.clicks[show.clicks])
      show.clicks += 1
    } else if (nextIndex !== show.index) go(nextIndex, 'forward')
  }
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
    const move = showMove(e.key)
    if (!move) return
    ;({
      next: forward,
      previous: () => go(prevIndex, 'back'),
      first: () => go(stepShown(show.doc.pages, -1, 1, order)),
      last: () => go(stepShown(show.doc.pages, show.doc.pages.length, -1, order)),
      end,
    })[move]()
    e.preventDefault()
    e.stopPropagation()
  }

  const fit = (width: number, height: number, w: number, h: number) =>
    Math.max(0.01, Math.min(w / width, h / height))
  const scale = $derived(fit(show.doc.width, height, box.w, box.h))
  const clock = (ms: number) => {
    const s = Math.floor(ms / 1000)
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  }

  // the audience window: the document's styles and fonts, and the current slide
  $effect(() => {
    const win = window.open('', 'gladoffice-audience', 'popup=yes,width=1280,height=720')
    audience = win
    untrack(() => arrive())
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
      props: { show, win, onKey, tools, motion, number: showNumber },
    })
    const closed = () => end()
    win.addEventListener('pagehide', closed)
    return () => {
      win.removeEventListener('pagehide', closed)
      watch.disconnect()
      void unmount(app)
      audience = null
      win.close()
    }
  })
  // the slide shown and the next are readied in idle time, not the whole deck at the start
  // (docs/spec/sound-effects.md, Ready before they play); after the audience window opened,
  // so the sounds' AudioContext is made in it while it is open
  $effect(() => {
    const near = nearSounds(show.doc, show.index)
    untrack(() => sounds.prepare(near))
  })
  $effect(() => () => {
    effects.quiet()
    clearTimeout(advance)
    sounds.close()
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

<svelte:head>
  {@html trustedHtml(`<style>${ANIMATION_CSS}</style>`)}
</svelte:head>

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
    <span data-presenter-hint class="hidden min-w-0 truncate text-xs text-ink-400 xl:block"
      >{t('Drag the audience window to the projector and press F there for full screen')}</span
    >
    <div class="ms-auto flex items-center gap-1" role="toolbar" aria-label={t('Slide show tools')}>
      <ShowToolButtons {tools} button="rounded p-1.5 hover:bg-ink-800" pressed="bg-ink-700" />
      <button
        type="button"
        data-show-mute
        aria-label={t('Mute sounds')}
        title={t('Mute sounds')}
        aria-pressed={muted}
        onclick={toggleMute}
        class="cursor-pointer rounded p-1.5 hover:bg-ink-800 {muted ? 'bg-ink-700' : ''}"
        ><Icon icon={muted ? VolumeX : Volume2} size={16} /></button
      >
    </div>
    <button
      type="button"
      onclick={end}
      class="flex items-center gap-1.5 rounded-lg bg-danger-strong px-3 py-1.5 text-xs font-semibold text-on-danger hover:bg-danger-strong/90"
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
      <div
        class="relative overflow-hidden rounded shadow-2xl"
        data-presenter-slide
        style:width="{show.doc.width * scale}px"
        style:height="{height * scale}px"
      >
        <!-- the clips play here without sound while the audience's window has it -->
        <ShowSlide
          step={show}
          {motion}
          show={showNumber}
          {scale}
          silent={!!audience}
          onplayed={played}
        >
          <InkLayer {tools} page={page.id} width={show.doc.width} {height} interactive />
        </ShowSlide>
        {#if tools.screen !== 'none'}
          <div
            data-show-screen={tools.screen}
            class="absolute inset-0 opacity-80 {tools.screen === 'black'
              ? 'bg-show'
              : 'bg-show-white'}"
          ></div>
        {/if}
      </div>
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
        class="artboard-scroll min-h-0 flex-1 overflow-auto whitespace-pre-wrap rounded-lg bg-ink-900 p-4 leading-relaxed"
        style:font-size="{notesSize}px"
      >
        {page.notes || t('No notes for this slide')}
      </div>
      <div class="flex shrink-0 justify-center gap-2">
        <button
          type="button"
          aria-label={t('Previous page')}
          disabled={prevIndex === show.index}
          onclick={() => go(prevIndex, 'back')}
          class="flex h-10 w-14 items-center justify-center rounded-lg bg-ink-800 hover:bg-ink-700"
          ><Icon icon={ChevronLeft} size={18} /></button
        >
        <button
          type="button"
          aria-label={t('Next page')}
          disabled={nextIndex === show.index &&
            (show.nav === 'back' || show.clicks >= timeline.clicks.length)}
          onclick={forward}
          class="flex h-10 w-14 items-center justify-center rounded-lg bg-ink-800 hover:bg-ink-700"
          ><Icon icon={ChevronRight} size={18} /></button
        >
      </div>
    </div>
  </div>
  <!-- every slide: click one to show it -->
  <div
    class="artboard-scroll flex shrink-0 gap-2 overflow-x-auto border-t border-ink-800 px-4 py-2"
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
