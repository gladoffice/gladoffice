<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronLeft, ChevronRight, Minus, Plus, Smartphone, Volume2, VolumeOff, X } from 'lucide'
  import { hasPhoneRemote } from '@gladoffice/platform/phone-remote'
  import { locale, t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import { pageShot } from '../../fly-through/shot'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { host } from '../host.svelte'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
  import InkLayer from '../show/InkLayer.svelte'
  import TalkCamera from '../show/TalkCamera.svelte'
  import TalkMark from '../show/TalkMark.svelte'
  import { clock, timeOfDay } from '../show/clock'
  import { ui } from '../uiState.svelte'
  import ShowToolButtons from '../show/ShowToolButtons.svelte'
  import ShowSlide from '../show/ShowSlide.svelte'
  import type { PhoneShow } from '../show/phone-show'
  import type { PresenterSession } from '../show/presenter-session.svelte'

  /**
   * The presenter window of presenter view (docs/spec/editors/presentation.md, Presenter
   * view): the current slide, the next one, the speaker notes and the time, drawn by the
   * editor's page into its pop-up. Its buttons, keys and wheel drive the session; the
   * audience sees the slides on the editor's page.
   */
  let { session, win }: { session: PresenterSession; win: Window } = $props()

  const show = $derived(session.show)
  const tools = $derived(session.tools)
  let notesSize = $state(20)
  /** the current slide's box, measured by this window's own observer (the editor's would
   * not see this window's layout) as the styles load and the window resizes */
  let box = $state({ w: 0, h: 0 })
  let root: HTMLElement
  let current: HTMLElement

  const fit = (width: number, height: number, w: number, h: number) =>
    Math.max(0.01, Math.min(w / width, h / height))
  const scale = $derived(fit(show.doc.width, session.height, box.w, box.h))
  const segments = $derived(session.segments)
  const inView = (i: number) => (node: HTMLElement) => {
    if (i === session.segment) node.scrollIntoView?.({ block: 'nearest' })
  }

  /** the phone remote's panel is open, and with it the server (docs/spec/phone-remote.md) */
  let phone = $state(false)
  const phoneShow: PhoneShow = {
    get doc() {
      return show.doc
    },
    get index() {
      return show.index
    },
    get elapsed() {
      return session.elapsed
    },
    get now() {
      return session.now
    },
    get tools() {
      return tools
    },
    step: (move) => session.step(move),
    go: (index) => session.go(index),
  }
  let phoneButton = $state<HTMLElement>()
  /** the Esc that closed the panel is still held: its repeats must not end the show */
  let escapeHeld = false
  const closePhone = () => {
    phone = false
    phoneButton?.focus()
  }

  $effect(() => {
    const measure = () => (box = { w: current.clientWidth, h: current.clientHeight })
    const onKey = (e: KeyboardEvent) => {
      escapeHeld &&= e.key === 'Escape' && e.repeat
      if (escapeHeld) return e.preventDefault()
      if (e.key === 'Escape' && (e.target as Element).closest?.('[data-phone-remote]')) {
        e.preventDefault()
        escapeHeld = true
        closePhone()
      } else session.onKey(e)
    }
    const onWheel = (e: WheelEvent) => session.onWheel(e, root)
    measure()
    const Observer = (win as Window & typeof globalThis).ResizeObserver
    const sizes = Observer ? new Observer(measure) : null
    sizes?.observe(current)
    win.addEventListener('resize', measure)
    win.addEventListener('keydown', onKey, true)
    win.addEventListener('wheel', onWheel, { passive: true })
    root.focus()
    return () => {
      sizes?.disconnect()
      win.removeEventListener('resize', measure)
      win.removeEventListener('keydown', onKey, true)
      win.removeEventListener('wheel', onWheel)
    }
  })
</script>

<!-- the stylesheet is scoped to .gladoffice-artboard; this wrapper adds no box of its own -->
<div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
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
      <span class="strong"
        >{t('Slide {n} of {count}', { n: show.index + 1, count: session.count })}</span
      >
      <span class="elapsed" aria-label={t('Elapsed time')}>{clock(session.elapsed)}</span>
      <button
        type="button"
        data-timer-pause
        aria-pressed={session.timerPaused}
        onclick={session.toggleTimer}
        class="timer-btn">{session.timerPaused ? t('Resume timer') : t('Pause timer')}</button
      >
      <button type="button" onclick={session.restartTimer} class="timer-btn"
        >{t('Restart timer')}</button
      >
      {#if ui.talk}<TalkMark talk={ui.talk} />{/if}
      <span class="clock" aria-label={t('Time')} data-clock
        >{timeOfDay(session.now, locale.current)}</span
      >
      <div class="toolbar" role="toolbar" aria-label={t('Slide show tools')}>
        <ShowToolButtons {tools} button="tool-btn" pressed="pressed" />
        <button
          type="button"
          data-show-mute
          aria-label={t('Mute sounds')}
          title={t('Mute sounds')}
          aria-pressed={session.muted}
          onclick={session.toggleMute}
          class="tool-btn show-mute"
          class:pressed={session.muted}
          ><Icon icon={session.muted ? VolumeOff : Volume2} size={16} /></button
        >
        {#if hasPhoneRemote()}
          <button
            bind:this={phoneButton}
            type="button"
            data-show-phone
            aria-label={t('Phone remote')}
            title={t('Phone remote')}
            aria-expanded={phone}
            onclick={() => (phone ? closePhone() : (phone = true))}
            class="tool-btn show-mute"
            class:pressed={phone}><Icon icon={Smartphone} size={16} /></button
          >
        {/if}
      </div>
      <button type="button" onclick={session.end} class="end-show">
        <Icon icon={X} size={14} />
        {t('End show')}
      </button>
    </div>

    <div class="stage">
      <div class="current-box" bind:this={current}>
        <div
          class="presenter-slide"
          data-presenter-slide
          role="presentation"
          onclick={session.follow}
          style:width="{show.doc.width * scale}px"
          style:height="{session.height * scale}px"
        >
          <!-- the clips play here without sound: the audience's page has it -->
          <ShowSlide
            step={show}
            motion={session.motion}
            show={session.number}
            {scale}
            clips={session.clips}
            silent
          >
            <InkLayer
              {tools}
              page={session.page.id}
              width={show.doc.width}
              height={session.height}
              interactive
            />
          </ShowSlide>
          {#if ui.talk}<TalkCamera talk={ui.talk} />{/if}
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
          {#if session.next}
            {@const next = session.next}
            {@const height = pageHeight(show.doc, next)}
            {@const scale = Math.min(260 / show.doc.width, 200 / height)}
            <!-- a picture of the next slide (with the typed values): its inputs take no typing -->
            <div
              class="next-frame"
              inert
              style:width="{show.doc.width * scale}px"
              style:height="{height * scale}px"
            >
              <div style:transform="scale({scale})" style:transform-origin="top left">
                <PageRenderer
                  page={next}
                  width={show.doc.width}
                  {height}
                  number={session.nextIndex + 1}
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
          {#if session.page.notes || !segments.length}
            <div>{session.page.notes || t('No notes for this slide')}</div>
          {/if}
          {#each segments as s, i (i)}
            <div
              class="segment"
              class:playing={i === session.segment}
              data-segment-notes
              {@attach inView(i)}
            >
              <!-- inline: spaces between these would show -->
              <span class="segment-start">{clock(s.start)}</span>{s.notes}
            </div>
          {/each}
        </div>
        <div class="nav">
          <button
            type="button"
            aria-label={t('Previous page')}
            disabled={session.prevIndex === show.index && !session.page.timeline}
            onclick={session.back}
            class="nav-btn"><Icon icon={ChevronLeft} size={18} mirrors /></button
          >
          <button
            type="button"
            aria-label={t('Next page')}
            disabled={session.nextIndex === show.index &&
              !session.page.timeline &&
              (show.nav === 'back' || show.clicks >= session.timeline.clicks.length)}
            onclick={session.forward}
            class="nav-btn"><Icon icon={ChevronRight} size={18} mirrors /></button
          >
        </div>
      </div>
    </div>
    {#if phone}
      <LazyPart
        part={lazyParts.phoneRemote}
        show={phoneShow}
        close={closePhone}
        onfail={closePhone}
      />
    {/if}
    <!-- every slide: click one to show it -->
    <div class="artboard-scroll strip" data-filmstrip role="toolbar" aria-label={t('Slides')}>
      {#each show.doc.pages as p, i (p.id)}
        <button
          type="button"
          aria-label={t('Slide {n} of {count}', { n: i + 1, count: session.count })}
          aria-current={i === show.index}
          onclick={() => session.go(i)}
          class="thumb"
          class:current={i === show.index}
          class:hidden-slide={p.hidden}
        >
          <PageThumbnail
            page={p}
            width={show.doc.width}
            height={pageHeight(show.doc, p)}
            targetWidth={show.doc.width * fit(show.doc.width, pageHeight(show.doc, p), 96, 96)}
            number={i + 1}
            flyThrough={pageShot(show.doc, p, 'still', true)}
          />
        </button>
      {/each}
    </div>
  </div>
</div>

<style>
  .presenter-view {
    position: fixed;
    inset: 0;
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
    direction: ltr;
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

  .segment {
    margin-top: 0.5rem;
    border-inline-start: 3px solid transparent;
    padding-inline-start: 0.5rem;
    color: var(--color-ink-400);
  }

  .segment.playing {
    border-color: var(--color-brand-400);
    color: var(--color-ink-50);
  }

  .segment-start {
    margin-inline-end: 0.5rem;
    font-size: 0.75em;
    font-variant-numeric: tabular-nums;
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
