<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { letterKey } from '@gladoffice/ui/letter-key'
  import { t } from '../../i18n'
  import type { MotionLevel } from '../../animation/reduce'
  import { pageHeight } from '../../utils/pages'
  import InkLayer from '../show/InkLayer.svelte'
  import ShowSlide from '../show/ShowSlide.svelte'
  import type { ShowStep } from '../show/stage'
  import type { ShowTools } from '../show/tools.svelte'
  import type { ShowClips } from '../show/show-clips'
  import { fieldKey } from '../../calc/live.svelte'
  import { leaveEndedShow } from '../actions'
  import { audienceFullScreen } from '../show/presenter-launch'

  /**
   * What the audience sees during presenter view, on the editor's own page (in its window
   * until a click or F puts it full screen): the current slide, scaled to fit, on black,
   * playing in step with the presenter window's. Keys and the wheel here steer the talk too
   * (docs/spec/editors/presentation.md, Presenter view).
   */
  let {
    show,
    onKey,
    onWheel,
    onFollow,
    onplayed,
    onPresenter,
    tools,
    clips,
    motion = 'full',
    number = 0,
  }: {
    show: ShowStep
    onKey: (event: KeyboardEvent) => void
    /** the mouse wheel steers the talk too; `stop` is where a scroller search ends */
    onWheel?: (event: WheelEvent, stop: Element) => void
    /** a click on the full-screen slides follows the link under it */
    onFollow?: (event: MouseEvent) => void
    /** the page and its automatic steps played (Advance Slide › After counts from here) */
    onplayed?: () => void
    /** no presenter window is open: "Open presenter view" opens one */
    onPresenter?: () => void
    /** the show's ink, laser and blank screen: the presenter's mirrored, and the pen and
     * laser picked here (their keys) draw and point here too */
    tools?: ShowTools
    /** the clips, playing as one with the presenter's copies */
    clips?: ShowClips
    /** the show's motion level and its number in the session (as the presenter's slide) */
    motion?: MotionLevel
    number?: number
  } = $props()

  let size = $state({ w: window.innerWidth || 1280, h: window.innerHeight || 720 })
  const page = $derived(show.doc.pages[show.index]!)
  const height = $derived(pageHeight(show.doc, page))
  const scale = $derived(Math.min(size.w / show.doc.width, size.h / height))

  /** "Click or press F for full screen": shown a few seconds on open and on pointer moves */
  let fullscreen = $state(untrack(() => !!document.fullscreenElement))
  let hint = $state(true)
  let hintTimer: ReturnType<typeof setTimeout> | undefined
  const showHint = () => {
    hint = true
    clearTimeout(hintTimer)
    hintTimer = setTimeout(() => (hint = false), 3000)
  }
  $effect(() => {
    showHint()
    const onFullscreen = () => (fullscreen = !!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFullscreen)
    window.addEventListener('pointermove', showHint)
    return () => {
      clearTimeout(hintTimer)
      document.removeEventListener('fullscreenchange', onFullscreen)
      window.removeEventListener('pointermove', showHint)
    }
  })

  let root: HTMLElement
  $effect(() => {
    const onResize = () => (size = { w: window.innerWidth, h: window.innerHeight })
    const keys = (e: KeyboardEvent) => {
      // never on to the editor behind the slides
      wrapTab(root, e)
      // a key typed into a number input on the slide is the input's
      if (fieldKey(e)) return
      if (letterKey(e) === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        void audienceFullScreen(window).then(leaveEndedShow)
        e.preventDefault()
        e.stopPropagation()
      } else onKey(e)
    }
    // a click on the slides in the window puts them full screen (not on a button of its own,
    // nor with the pen or laser, whose clicks draw or point; F still does)
    const click = (e: MouseEvent) => {
      if (tools && tools.tool !== 'arrow') return
      if (document.fullscreenElement) onFollow?.(e)
      else if (!(e.target as Element).closest?.('button'))
        void audienceFullScreen(window).then(leaveEndedShow)
    }
    const wheel = (e: WheelEvent) => onWheel?.(e, root)
    root.addEventListener('click', click)
    window.addEventListener('resize', onResize)
    // first: the editor's own keys under the show never see these
    window.addEventListener('keydown', keys, true)
    window.addEventListener('wheel', wheel, { passive: true })
    return () => {
      root.removeEventListener('click', click)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('keydown', keys, true)
      window.removeEventListener('wheel', wheel)
    }
  })
</script>

<div
  bind:this={root}
  data-audience-slide
  data-index={show.index}
  style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:black;overflow:hidden"
>
  <ShowSlide step={show} {motion} show={number} {scale} {clips} {onplayed}>
    {#if tools}<InkLayer {tools} page={page.id} width={show.doc.width} {height} interactive />{/if}
  </ShowSlide>
  {#if tools && tools.screen !== 'none'}
    <div
      data-show-screen={tools.screen}
      style="position:absolute;inset:0"
      style:background={tools.screen === 'black' ? 'black' : 'white'}
    ></div>
  {/if}
  <!-- chrome, so never printed -->
  {#if onPresenter}
    <button
      type="button"
      data-open-presenter
      data-shown={hint}
      class="open-presenter"
      class:shown={hint}
      onclick={onPresenter}>{t('Open presenter view')}</button
    >
  {/if}
  {#if !fullscreen}
    <div
      data-fullscreen-hint
      data-shown={hint}
      aria-hidden={!hint}
      class="fullscreen-hint"
      class:shown={hint}
    >
      {t('Click or press F for full screen')}
    </div>
  {/if}
</div>

<style>
  .fullscreen-hint,
  .open-presenter {
    position: absolute;
    bottom: 1rem;
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-scrim) 75%, transparent);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-on-scrim);
    opacity: 0%;
  }

  .fullscreen-hint {
    pointer-events: none;
    inset-inline-end: 1rem;
  }

  .open-presenter {
    inset-inline-start: 1rem;
    cursor: pointer;
  }

  /* a keyboard user who reaches it sees it */
  .open-presenter:focus-visible {
    opacity: 100%;
  }

  @media (prefers-reduced-motion: no-preference) {
    .fullscreen-hint,
    .open-presenter {
      transition-property: opacity;
      transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
      transition-duration: 700ms;
    }
  }

  @media print {
    .fullscreen-hint,
    .open-presenter {
      display: none;
    }
  }

  .shown {
    opacity: 100%;
  }
</style>
