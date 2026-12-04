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
  import { hiddenNext, nextShown, pageHeight, showOrder, stepShown } from '../../utils/pages'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import { pageShot } from '../../fly-through/shot'
  import { toast } from '../overlays.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import AudienceSlide from './AudienceSlide.svelte'
  import InkLayer from '../show/InkLayer.svelte'
  import { ShowTools, showMove } from '../show/tools.svelte'
  import { ShowWheel } from '../show/wheel'
  import ShowToolButtons from '../show/ShowToolButtons.svelte'
  import ShowSlide from '../show/ShowSlide.svelte'
  import { showSession, showSounds, showTimeline, soundWindow, type ShowStep } from '../show/stage'
  import { CalcLive, calcLiveContext, fieldKey, provideCalcLive } from '../../calc/live.svelte'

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
  /**
   * the values typed into number inputs: this show's own, from the defaults, the same
   * object in both windows (docs/spec/editors/presentation.md, Interactive slides)
   */
  const live = new CalcLive(() => show.doc)
  provideCalcLive(live)
  const showNumber = ++showSession.count
  $effect(() => () => {
    ui.customShow = null
  })
  const count = $derived(show.doc.pages.length)
  const page = $derived(show.doc.pages[show.index]!)
  /** the next and previous slides the talk shows (hidden ones are skipped); a show that
   * loops until Esc goes on from its last slide to its first */
  const nextIndex = $derived(nextShown(show.doc.pages, show.index, !!show.doc.show?.loop, order))
  const prevIndex = $derived(stepShown(show.doc.pages, show.index, -1, order))
  // a looping show never ends: one slide alone comes round again
  const next = $derived(
    nextIndex === show.index && !show.doc.show?.loop ? undefined : show.doc.pages[nextIndex],
  )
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
  /** S or +: an automatic show waits until it is resumed */
  let paused = false
  let appeared = Date.now()
  const played = () => {
    const wait = page.advanceAfter
    const shown = show.index
    clearTimeout(advance)
    if (wait === undefined) return
    const tick = (ms: number) => {
      advance = setTimeout(() => {
        if (show.index !== shown) return
        if (paused || tools.tool !== 'arrow' || tools.screen !== 'none') return tick(wait)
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
  /** what each of the keys' moves does; the wheel's steps are two of them */
  const moves = {
    next: forward,
    previous: () => go(prevIndex, 'back'),
    first: () => go(stepShown(show.doc.pages, -1, 1, order)),
    last: () => go(stepShown(show.doc.pages, show.doc.pages.length, -1, order)),
    end,
    pause: () => (paused = !paused),
    hidden: () => {
      const at = hiddenNext(show.doc.pages, show.index, order)
      if (at !== null) go(at, 'forward')
    },
  }
  const onKey = (e: KeyboardEvent) => {
    // a key typed into a number input on a slide is the input's
    if (fieldKey(e)) return
    if ((e.target as HTMLElement).closest?.('button') && (e.key === ' ' || e.key === 'Enter'))
      return
    if (tools.key(e, page.id)) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    const move = showMove(e.key, !(e.ctrlKey || e.metaKey || e.altKey))
    if (!move) return
    moves[move]()
    e.preventDefault()
    e.stopPropagation()
  }
  const wheel = new ShowWheel()
  /**
   * the mouse wheel steps the show as PowerPoint's does (docs/spec/editors/design-slide-tools.md,
   * Mouse wheel), in this window or the audience's; the notes and the filmstrip scroll under it
   */
  const onWheel = (e: WheelEvent, stop: Element) => {
    const step = wheel.step(e, stop)
    if (!step) return
    // any key brings a blanked screen back; so does a step
    if (tools.screen !== 'none') tools.screen = 'none'
    else moves[step]()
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
      props: { show, win, onKey, onWheel, tools, motion, number: showNumber },
      context: calcLiveContext(live),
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
    const onOwnWheel = (e: WheelEvent) => onWheel(e, root)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('wheel', onOwnWheel, { passive: true })
    root.focus()
    return () => {
      clearInterval(timer)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('wheel', onOwnWheel)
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
  class="presenter-view"
>
  <div class="top-bar">
    <span class="strong">{t('Slide {n} of {count}', { n: show.index + 1, count })}</span>
    <span class="elapsed" aria-label={t('Elapsed time')}>{clock(elapsed)}</span>
    <button
      type="button"
      data-timer-pause
      aria-pressed={timerPaused}
      onclick={toggleTimer}
      class="timer-btn">{timerPaused ? t('Resume timer') : t('Pause timer')}</button
    >
    <button type="button" onclick={restartTimer} class="timer-btn">{t('Restart timer')}</button>
    <span class="clock" aria-label={t('Time')} data-clock
      >{new Date(now).toLocaleTimeString(locale.current, {
        hour: '2-digit',
        minute: '2-digit',
      })}</span
    >
    <span data-presenter-hint class="presenter-hint"
      >{t('Drag the audience window to the projector and press F there for full screen')}</span
    >
    <div class="toolbar" role="toolbar" aria-label={t('Slide show tools')}>
      <ShowToolButtons {tools} button="tool-btn" pressed="pressed" />
      <button
        type="button"
        data-show-mute
        aria-label={t('Mute sounds')}
        title={t('Mute sounds')}
        aria-pressed={muted}
        onclick={toggleMute}
        class="tool-btn show-mute"
        class:pressed={muted}><Icon icon={muted ? VolumeX : Volume2} size={16} /></button
      >
    </div>
    <button type="button" onclick={end} class="end-show">
      <Icon icon={X} size={14} />
      {t('End show')}
    </button>
  </div>

  <div class="stage">
    <div class="current-box" bind:clientWidth={box.w} bind:clientHeight={box.h}>
      <div
        class="presenter-slide"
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
            class="screen"
            class:black={tools.screen === 'black'}
          ></div>
        {/if}
      </div>
    </div>

    <div class="side">
      <div data-next-slide class="next-slide">
        <div class="next-title">{t('Next slide')}</div>
        {#if next}
          {@const height = pageHeight(show.doc, next)}
          {@const scale = 260 / show.doc.width}
          <!-- a picture of the next slide (with the typed values): its inputs take no typing -->
          <div class="next-frame" inert style:width="260px" style:height="{height * scale}px">
            <div style:transform="scale({scale})" style:transform-origin="top left">
              <PageRenderer
                page={next}
                width={show.doc.width}
                {height}
                number={nextIndex + 1}
                flyThrough={pageShot(show.doc, next, 'still')}
              />
            </div>
          </div>
        {:else}
          <div class="end-note">{t('End of slides')}</div>
        {/if}
      </div>
      <div class="notes-bar">
        <span class="strong">{t('Speaker notes')}</span>
        <button
          type="button"
          aria-label={t('Smaller text')}
          title={t('Smaller text')}
          onclick={() => (notesSize = Math.max(12, notesSize - 2))}
          class="notes-btn smaller"><Icon icon={Minus} size={12} /></button
        >
        <button
          type="button"
          aria-label={t('Larger text')}
          title={t('Larger text')}
          onclick={() => (notesSize = Math.min(48, notesSize + 2))}
          class="notes-btn"><Icon icon={Plus} size={12} /></button
        >
      </div>
      <div class="artboard-scroll notes" style:font-size="{notesSize}px">
        {page.notes || t('No notes for this slide')}
      </div>
      <div class="nav">
        <button
          type="button"
          aria-label={t('Previous page')}
          disabled={prevIndex === show.index}
          onclick={() => go(prevIndex, 'back')}
          class="nav-btn"><Icon icon={ChevronLeft} size={18} /></button
        >
        <button
          type="button"
          aria-label={t('Next page')}
          disabled={nextIndex === show.index &&
            (show.nav === 'back' || show.clicks >= timeline.clicks.length)}
          onclick={forward}
          class="nav-btn"><Icon icon={ChevronRight} size={18} /></button
        >
      </div>
    </div>
  </div>
  <!-- every slide: click one to show it -->
  <div class="artboard-scroll strip" data-filmstrip role="toolbar" aria-label={t('Slides')}>
    {#each show.doc.pages as p, i (p.id)}
      <button
        type="button"
        aria-label={t('Slide {n} of {count}', { n: i + 1, count })}
        aria-current={i === show.index}
        onclick={() => go(i)}
        class="thumb"
        class:current={i === show.index}
        class:hidden-slide={p.hidden}
      >
        <PageThumbnail
          page={p}
          width={show.doc.width}
          height={pageHeight(show.doc, p)}
          targetWidth={96}
          number={i + 1}
          flyThrough={pageShot(show.doc, p, 'still', true)}
        />
      </button>
    {/each}
  </div>
</div>

<style>
  .presenter-view {
    position: fixed;
    inset: 0;
    z-index: 95;
    display: flex;
    flex-direction: column;
    background-color: var(--color-ink-950);
    color: var(--color-ink-50);
    outline-style: none;
  }

  .top-bar {
    display: flex;
    height: 3rem;
    flex-shrink: 0;
    align-items: center;
    gap: 1rem;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-800);
    padding-inline: 1rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
  }

  .strong {
    font-weight: 600;
  }

  .elapsed {
    color: var(--color-ink-300);
    font-variant-numeric: tabular-nums;
  }

  .timer-btn {
    border-radius: 0.25rem;
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-300);
  }

  @media (hover: hover) {
    .timer-btn:hover {
      background-color: var(--color-ink-800);
    }
  }

  .clock {
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }

  .presenter-hint {
    display: none;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  @media (width >= 80rem) {
    .presenter-hint {
      display: block;
    }
  }

  .toolbar {
    margin-inline-start: auto;
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  /* the toolbar's buttons; ShowToolButtons gets the same classes */
  .toolbar :global(.tool-btn) {
    border-radius: 0.25rem;
    padding: 0.375rem;
  }

  .toolbar :global(.tool-btn.pressed) {
    background-color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .toolbar :global(.tool-btn:hover) {
      background-color: var(--color-ink-800);
    }
  }

  .show-mute {
    cursor: pointer;
  }

  .end-show {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    background-color: var(--color-danger-strong);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-on-danger);
  }

  @media (hover: hover) {
    .end-show:hover {
      background-color: color-mix(in oklab, var(--color-danger-strong) 90%, transparent);
    }
  }

  .stage {
    display: grid;
    min-height: 0;
    flex: 1;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: 1rem;
    padding: 1rem;
  }

  .current-box {
    display: flex;
    min-height: 0;
    align-items: center;
    justify-content: center;
  }

  .presenter-slide {
    position: relative;
    overflow: hidden;
    border-radius: 0.25rem;
    box-shadow: 0 25px 50px -12px var(--ab-black-25);
  }

  .screen {
    position: absolute;
    inset: 0;
    background-color: var(--color-show-white);
    opacity: 80%;
  }

  .black {
    background-color: var(--color-show);
  }

  .side {
    display: flex;
    min-height: 0;
    flex-direction: column;
    gap: 0.75rem;
  }

  .next-slide {
    flex-shrink: 0;
  }

  .next-title {
    margin-bottom: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-400);
  }

  .next-frame {
    overflow: hidden;
    border-radius: 0.25rem;
  }

  .end-note {
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-400);
  }

  .notes-bar {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  .notes-btn {
    border-radius: 0.25rem;
    padding: 0.25rem;
  }

  .smaller {
    margin-inline-start: auto;
  }

  @media (hover: hover) {
    .notes-btn:hover {
      background-color: var(--color-ink-800);
    }
  }

  .notes {
    min-height: 0;
    flex: 1;
    overflow: auto;
    border-radius: 0.5rem;
    background-color: var(--color-ink-900);
    padding: 1rem;
    line-height: 1.625;
    white-space: pre-wrap;
  }

  .nav {
    display: flex;
    flex-shrink: 0;
    justify-content: center;
    gap: 0.5rem;
  }

  .nav-btn {
    display: flex;
    height: 2.5rem;
    width: 3.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    background-color: var(--color-ink-800);
  }

  @media (hover: hover) {
    .nav-btn:hover {
      background-color: var(--color-ink-700);
    }
  }

  .strip {
    display: flex;
    flex-shrink: 0;
    gap: 0.5rem;
    overflow-x: auto;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-800);
    padding-inline: 1rem;
    padding-block: 0.5rem;
  }

  .thumb {
    flex-shrink: 0;
    border-radius: 0.25rem;
    outline-offset: 2px;
    opacity: 70%;
  }

  .current {
    outline-style: solid;
    outline-width: 2px;
    outline-color: var(--color-brand-400);
    opacity: 100%;
  }

  .current.hidden-slide {
    opacity: 40%;
  }

  @media (hover: hover) {
    .thumb:not(.current):hover {
      opacity: 100%;
    }
  }
</style>
