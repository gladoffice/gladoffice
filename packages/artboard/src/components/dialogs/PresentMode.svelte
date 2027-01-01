<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { untrack } from 'svelte'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { menuRowsKey } from '@gladoffice/ui/svelte/menu'
  import { ChevronLeft, ChevronRight, Smartphone, Volume2, VolumeOff, X } from 'lucide'
  import { hasPhoneRemote } from '@gladoffice/platform/phone-remote'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import {
    hiddenNext,
    isPortraitSlide,
    nextShown,
    pageHeight,
    showEnd,
    showOrder,
    showStart,
    stepShown,
  } from '../../utils/pages'
  import { resolveKind } from '../../export/html/kind'
  import { ANIMATION_CSS, transitionAnimation } from '../../animation/keyframes'
  import { artboardPlayer } from '../../animation/player'
  import { livePieces } from '../../animation/pieces'
  import { buildTimeline, type Timeline } from '../../animation/timeline'
  import { policyMotionLevel } from '../../animation/reduce'
  import { documentSeed } from '../../animation/random'
  import { morphPairs, playMorph } from '../../animation/morph'
  import { createSoundPlayer } from '../../sound/player'
  import { documentSounds, nearSounds } from '../../sound/sounds'
  import type { Page } from '../../types'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import { provideEmbedLive } from '../../embed/preview.svelte'
  import { provideLiveLightFields } from '../../lightfield/live.svelte'
  import { CalcLive, fieldKey, provideCalcLive } from '../../calc/live.svelte'
  import { EscapeLock, fullScreenLeft, showEscapeDown, showEscapeUp } from '../show/escape-lock'
  import { slidesOf } from '../../fly-through/slides'
  import type FlyThroughShow from '../show/FlyThroughShow.svelte'
  import { fillToCss } from '../../utils/fills'
  import { keepInk } from '../show/keep-ink'
  import InkLayer from '../show/InkLayer.svelte'
  import ShowGrid from '../show/ShowGrid.svelte'
  import TalkCamera from '../show/TalkCamera.svelte'
  import TalkMark from '../show/TalkMark.svelte'
  import { PresentPhone } from '../show/present-phone.svelte'
  import { ShowTools, showMove } from '../show/tools.svelte'
  import { ShowWheel } from '../show/wheel'
  import { keepAwake } from '@gladoffice/platform/keep-awake'
  import { StageClock, stepsFrom, withoutClips, type ClockMoment } from '../show/slide-clock'
  import {
    firedSteps,
    followLink,
    showSession,
    showSounds,
    showTimeline,
    triggerAt,
    zoomReturn,
    ZOOM_MS,
    type ZoomReturn,
  } from '../show/stage'
  import ShowToolButtons from '../show/ShowToolButtons.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
  import { ui } from '../uiState.svelte'
  import { choiceDialog } from '../overlays.svelte'
  import { focusShow, showFullScreen, startPresenter } from '../actions'

  /**
   * Full-screen presenter: one page at a time, scaled to fit.
   * → / Space / PageDown / click / wheel down = next build or page · ← / PageUp / wheel up =
   * back (shown finished) · Home/End · Esc = exit. Entrance animations, click builds, page
   * transitions and links play. The pen, the laser pointer and a black or white screen work as in PowerPoint.
   */
  type Nav = 'forward' | 'back'
  // an embed loads in the show when it is clicked (docs/spec/editors.md, Embeds)
  provideEmbedLive('show')
  // the values typed into number inputs: this show's own, from the defaults
  // (docs/spec/editors/presentation.md, Interactive slides)
  provideCalcLive(new CalcLive(() => editor.doc))

  /** a custom show plays only its slides, in its order, from its first */
  const order = untrack(() => showOrder(editor.doc, ui.customShow))
  let index = $state(untrack(() => showStart(editor.doc.pages, order) ?? editor.pageIndex))
  // however the show ends, the next one plays every slide again (but the presenter view
  // that Alt+F5 hands the show to plays the same custom show)
  $effect(() => () => {
    if (!ui.presenter) ui.customShow = null
  })
  let nav = $state<Nav>('forward')
  let size = $state({ w: window.innerWidth, h: window.innerHeight })
  let chrome = $state(true)
  let root: HTMLElement
  /** the current page's node (a new one per page) */
  let pageNode = $state<HTMLElement>()
  let player: ReturnType<typeof artboardPlayer> | null = null
  let hideTimer: ReturnType<typeof setTimeout> | undefined
  const tools = new ShowTools()
  const startedAt = Date.now()
  const phone = new PresentPhone(() => focusShow(root))

  const doc = $derived(editor.doc)
  const count = $derived(doc.pages.length)
  const page = $derived(doc.pages[Math.min(index, count - 1)])
  const ph = $derived(pageHeight(doc, page))
  // a long design fits the width and scrolls; everything else, a portrait slide too, fits the screen
  const long = $derived(resolveKind(doc) !== 'deck' && ph / doc.width > (size.h / size.w) * 1.6)
  const scale = $derived(long ? size.w / doc.width : Math.min(size.w / doc.width, size.h / ph))
  const hasBuilds = $derived(!!page.timeline || buildTimeline(page).clicks.length > 0)
  /**
   * a deck's fly-through: its move replaces the slide transition, the slide's builds
   * start once it has arrived (docs/spec/fly-through.md, 2.4)
   */
  const hasFlyThrough = $derived(!!doc.flyThrough && doc.kind === 'deck')
  const flatSlides = $derived(slidesOf(doc.flyThrough) === 'flat')
  const flyThroughPlanes = $derived(hasFlyThrough && !flatSlides)
  let flyThroughShow = $state<FlyThroughShow>()
  let arrival: Promise<void> | null = null
  let flyThroughMoving = $state(false)

  /**
   * the motion level, read when the show starts: the document's motion policy, else the
   * viewer's own (docs/spec/motion.md, 1.5 and 9.26)
   */
  const motion = policyMotionLevel(editor.doc.motion?.policy)
  const transitionMotion = $derived(flatSlides && motion !== 'full' ? 'off' : motion)
  // light fields play live at that level (docs/spec/editors/design-objects.md, Light fields)
  provideLiveLightFields(() => motion)
  /** shows started in this session: `random` transitions pick from it (motion.md, 1.7) */
  const show = ++showSession.count

  // transition and effect sounds (docs/spec/sound-effects.md, Playing in Present)
  const sounds = createSoundPlayer()
  // the Mute toggle lasts for the session (docs/spec/sound-effects.md)
  let muted = $state(showSession.muted)
  sounds.muted = showSession.muted
  const toggleMute = () => {
    muted = !muted
    showSession.muted = muted
    sounds.muted = muted
    if (!muted) sounds.prepare(nearSounds(doc, index))
  }
  /** the deck's sounds by key, as the timeline names them */
  const soundByKey = $derived(documentSounds(doc))
  /** each sounding step of a group as it starts; a new page or the end of the show drops them */
  const { steps: soundSteps, quiet } = showSounds(sounds, motion, () => soundByKey)
  /** a slide with a timeline: its clock */
  let clock: StageClock | null = null
  /** the click group the next forward plays */
  let clickAt = 0
  /** the elements clicked on this visit that start effects of their own */
  let fired: string[] = []
  let shownTimeline: Timeline | null = null
  $effect(() => () => sounds.close())
  // a talk being recorded hears what the show does (design-slide-tools.md, Record a talk)
  $effect(() => ui.talk?.screen(ended ? 'black' : tools.screen))
  $effect(() => {
    if (ui.talk?.over) untrack(exit)
  })
  $effect(keepAwake)
  // the page shown and the next are readied in idle time, not the whole deck at the start
  // (docs/spec/sound-effects.md, Ready before they play)
  $effect(() => {
    const near = nearSounds(doc, index)
    untrack(() => sounds.prepare(near))
  })

  /** Alt+F5 hands the show to presenter view, which keeps the screen full */
  let handOff = false
  const exit = () => {
    // once: leaving full screen after the page's own Esc comes back here
    if (!ui.presenting) return
    if (document.fullscreenElement && !handOff)
      void document.exitFullscreen().catch(() => undefined)
    if (rehearsing) {
      record()
      ui.rehearse = false
      const pages = doc.pages.map((p) => p.id)
      const times = new Map([...timings].map(([i, ms]) => [pages[i]!, Math.round(ms / 100) * 100]))
      void choiceDialog({
        title: t('Keep the new slide timings?'),
        choices: [
          { id: 'keep', label: t('Keep'), primary: true },
          { id: 'discard', label: t("Don't keep") },
        ],
        unasked: 'keep',
      }).then((answer) => {
        if (answer === 'keep') editor.setPageTimings(times)
        return keepInk(tools.ink)
      })
    } else if (handOff) ui.showInk = tools.ink
    else void keepInk(tools.ink)
    ui.presenting = false
    ui.reading = false
    ui.customShow = null
    // leave the editor on the page the talk ended on
    editor.setPageIndex(index)
  }

  /** the slide shown before this one (Last Viewed) */
  let lastViewed = $state<number | null>(null)
  /** PowerPoint's black screen after the last slide */
  let ended = $state(false)
  /** digits typed to jump to a slide (a number, then Enter) */
  let typed = ''
  /** the show's right-click menu and its slide grid (See All Slides) */
  let menu = $state<{ x: number; y: number } | null>(null)
  let grid = $state(false)
  /** S or +: an automatic show waits until it is resumed */
  let paused = false

  /** Rehearse Timings: how long each slide stayed (ms, by page index) */
  const rehearsing = untrack(() => ui.rehearse)
  const timings = new Map<number, number>()
  let shownAt = Date.now()
  let rehearsed = $state(0)
  const record = () => {
    if (!rehearsing) return
    timings.set(index, (timings.get(index) ?? 0) + (Date.now() - shownAt))
    shownAt = Date.now()
  }
  $effect(() => {
    if (!rehearsing) return
    const t = setInterval(() => (rehearsed = Date.now() - shownAt), 250)
    return () => clearInterval(t)
  })

  /** the zooms being followed: where to come back to, after which slide */
  const returns: ZoomReturn[] = []
  /** this turn zooms into its slide */
  let zooming = $state(false)
  /** the slide a Morph comes from, while it plays */
  let morphFrom = $state.raw<Page | null>(null)
  /** the slides left by clicking a board in view, to come back to with Previous (11.4) */
  const visited: number[] = []
  const go = (i: number, how: Nav = i < index ? 'back' : 'forward') => {
    // any move but coming back along them forgets the boards visited
    visited.length = 0
    record()
    const next = Math.max(0, Math.min(count - 1, i))
    ended = false
    morphFrom =
      how === 'forward' &&
      next !== index &&
      !(flatSlides && transitionMotion === 'off') &&
      doc.pages[next]?.transition?.effect === 'morph'
        ? page
        : null
    if (next !== index) lastViewed = index
    nav = how
    zooming = false
    if (hasFlyThrough && flyThroughShow && next !== index) {
      const done = flyThroughShow.move(index, next)
      if (flyThroughPlanes) {
        morphFrom = null
        arrival = done
        flyThroughMoving = true
        void done.then(() => arrival === done && (flyThroughMoving = false))
      }
    }
    index = next
  }
  /** follow a zoom: into its slide (or its section's first), coming back when it returns */
  const zoomInto = (i: number, zoom: Element) => {
    const back = zoomReturn(doc, index, i, zoom)
    if (back) returns.push(back)
    go(i, 'forward')
    zooming = true
  }
  /** Loop until Esc; Rehearse Timings goes round once, so each slide is timed once */
  const looping = $derived(!rehearsing && !!doc.show?.loop)
  /** the next or previous page the talk shows (hidden slides are skipped); a show that
   * loops until Esc goes on from its last slide to its first, not to the end screen */
  const nextIndex = $derived(nextShown(doc.pages, index, looping, order))
  const prevIndex = $derived(stepShown(doc.pages, index, -1, order))
  /** the next click build, or the next page once the builds are used up */
  const forward = () => {
    if (ended) return exit()
    if (clock?.forward()) return
    if (!clock && player?.next()) {
      soundSteps(shownTimeline?.clicks[clickAt++])
      return ui.talk?.click()
    }
    // the end of a zoom's slide or section: back to the zoom's slide, shown finished
    const back = returns.at(-1)
    if (back && back.after === index) {
      returns.pop()
      return go(back.to, 'back')
    }
    if (nextIndex !== index) go(nextIndex, 'forward')
    // a looping show of one slide stays on it until Esc
    else if (!looping) ended = true
  }
  const back = () => {
    if (ended) ended = false
    else if (clock?.back()) return
    else if (visited.length) {
      const path = visited.slice(0, -1)
      const to = visited.at(-1)!
      go(to, 'back')
      visited.push(...path)
    } else if (prevIndex !== index) go(prevIndex, 'back')
  }

  /** what each of the keys' moves does; the wheel's steps are two of them */
  const moves = {
    next: forward,
    previous: back,
    first: () => go(showEnd(doc.pages, 1, index, order)),
    last: () => go(showEnd(doc.pages, -1, index, order), 'back'),
    end: exit,
    pause: () => (paused = !paused),
    hidden: () => {
      const at = hiddenNext(doc.pages, index, order)
      if (at !== null) go(at, 'forward')
    },
  }
  const wheel = new ShowWheel()
  /** the mouse wheel steps as PowerPoint's does (docs/spec/editors/design-slide-tools.md, Mouse wheel) */
  const onWheel = (e: WheelEvent) => {
    // the show's menu and its slide grid take the wheel themselves
    if (menu || grid) return
    const step = wheel.step(e, root)
    if (step) stepTo(step)
  }
  /** a step of the wheel or of the phone */
  const stepTo = (step: 'next' | 'previous') => {
    typed = ''
    // any key brings a blanked screen back; so does a step
    if (tools.screen !== 'none') tools.screen = 'none'
    else moves[step]()
  }

  const poke = () => {
    chrome = true
    clearTimeout(hideTimer)
    hideTimer = setTimeout(() => (chrome = false), 2200)
  }

  $effect(() => {
    // Reading View plays in the window; the show takes the screen: the whole page, so that
    // Alt+F5 hands it to presenter view without asking again (presentation.md, Presenter view)
    if (!ui.reading) showFullScreen(document.documentElement)
    // the keys are the show's, not the field the editor had focused
    focusShow(root)
    poke()
    const onResize = () => (size = { w: window.innerWidth, h: window.innerHeight })
    // Escape in full screen (docs/spec/editors/presentation.md, Interactive slides): where
    // the browser has Keyboard Lock the show locks Escape while full screen, so a short
    // press reaches the page and a held one leaves full screen (the show goes on); without
    // it the browser's own Esc leaves full screen: with an input focused that Esc is the one
    // that leaves the input and the show goes on in the window, otherwise it ends the show
    const escLock = new EscapeLock()
    /** a short Escape ends the show on its release (Keyboard Lock only) */
    let escWaiting = false
    const onFs = () => {
      if (document.fullscreenElement) return escLock.lock()
      const locked = escLock.held
      escLock.unlock()
      escWaiting = false
      const active = document.activeElement
      const inInput =
        active instanceof HTMLElement && !!active.closest('[data-show-input], [data-phone-remote]')
      const left = fullScreenLeft(locked, inInput)
      if (left === 'leave-input') (active as HTMLElement).blur()
      else if (left === 'end') exit()
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const end = showEscapeUp(escWaiting, !!document.fullscreenElement)
      if (escWaiting) {
        e.preventDefault()
        e.stopPropagation()
      }
      escWaiting = false
      if (end) exit()
    }
    const onKey = (e: KeyboardEvent) => {
      // never on to the editor behind the show; an open menu has its own Tab
      if (!menu && root) wrapTab(root, e)
      // a key typed into a number input on the slide is the input's
      if (fieldKey(e) || phone.key(e)) return
      if (menu || grid) {
        if (e.key === 'Escape') {
          menu = null
          grid = false
          e.preventDefault()
          e.stopPropagation()
        }
        return
      }
      if (tools.key(e, page.id)) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      // a slide number, then Enter, goes to that slide
      if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        typed += e.key
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (e.key === 'Enter' && typed) {
        go(Number(typed) - 1)
        typed = ''
        e.preventDefault()
        e.stopPropagation()
        return
      }
      typed = ''
      // on a long page the up/down arrows scroll it instead of turning pages
      if (long && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) return
      // Alt+F5: the presenter view of a deck, at the slide on show
      if (e.key === 'F5' && e.altKey && resolveKind(doc) === 'deck') {
        e.preventDefault()
        // a rehearsal is timed here and asks to keep its timings on ending: no hand-off, so
        // that question never opens over the audience's show
        if (rehearsing) return
        // the custom show playing goes on in the presenter view
        const show = ui.customShow
        handOff = true
        exit()
        ui.customShow = show
        startPresenter()
        return
      }
      const move = showMove(e)
      if (!move) return
      if (e.key === 'Escape') {
        const esc = showEscapeDown(escLock.held, e.repeat)
        if (esc !== 'end') {
          if (esc === 'wait') escWaiting = true
          e.preventDefault()
          e.stopPropagation()
          return
        }
      }
      moves[move]()
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('resize', onResize)
    document.addEventListener('fullscreenchange', onFs)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('fullscreenchange', onFs)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('wheel', onWheel)
      escLock.unlock()
      clearTimeout(hideTimer)
    }
  })

  // start each page hidden and play it in, or show it finished when coming back to it
  $effect(() => {
    const node = pageNode
    if (!node) return
    return untrack(() => {
      // a new page starts at its top (the previous one may have been scrolled)
      root.scrollTop = 0
      const timeline = showTimeline(doc, page, motion)
      const p = artboardPlayer(node, withoutClips(page, timeline), livePieces)
      player = p
      quiet()
      ui.talk?.slide(page.id, { back: nav === 'back', zoom: zooming })
      shownTimeline = timeline
      clickAt = 0
      fired = []
      // the page's own sound as it appears going forward (also without a transition)
      if (nav === 'forward') sounds.play(page.transitionSound)
      // Morph: the elements both slides have travel from the old slide's places
      const from = morphFrom
      // (reduced motion keeps the tween at 200 ms, 1.5)
      if (from && nav === 'forward' && page.transition?.effect === 'morph' && motion !== 'off')
        playMorph(
          node,
          morphPairs(from, page),
          page,
          motion === 'full' ? page.transition.duration : 200,
        )
      // Advance Slide › After: once its own animations have played and its time (counted
      // from when it appeared, as PowerPoint counts it) has passed, the slide moves on by
      // itself (to its next click build, then the next slide); not while rehearsing
      let timer: ReturnType<typeof setTimeout> | undefined
      let stopped = false
      const wait = page.advanceAfter
      const shown = index
      const appeared = Date.now()
      const tick = (ms = wait) => {
        if (wait === undefined || ms === undefined || rehearsing || stopped) return
        timer = setTimeout(() => {
          // this slide's timer only: once the show has moved on it stops
          if (stopped || index !== shown) return
          if (paused || tools.tool !== 'arrow' || tools.screen !== 'none' || menu || grid) {
            // a looping show of one slide with nothing left to play has nothing to wait for
            const played = !clock && clickAt >= (shownTimeline?.clicks.length ?? 0)
            if (looping && nextIndex === index && played) return
            return tick()
          }
          const builds = clickAt
          forward()
          // still on this slide (a build played): wait again; a looping show of one slide
          // with nothing left to play stays put without polling; a clock waits at its next stop
          const still = looping && nextIndex === index && clickAt === builds
          if (!clock && index === shown && !ended && !still) tick()
        }, ms)
      }
      if (page.timeline) {
        const change = (moment: ClockMoment) => {
          clearTimeout(timer)
          quiet()
          soundSteps(stepsFrom(timeline.auto, moment))
        }
        const stage = { root: node, player: p, page, timeline }
        clock = new StageClock(stage, arrival, nav === 'back', change, () => tick())
      } else if (nav === 'back') {
        p.finish()
        tick()
      } else {
        p.reset()
        // with a fly-through, the builds start once the camera has arrived
        void (arrival ?? Promise.resolve()).then(() => {
          if (stopped) return
          soundSteps(timeline.auto)
          void p.playAuto().then(() => tick(Math.max(0, (wait ?? 0) - (Date.now() - appeared))))
        })
      }
      return () => {
        stopped = true
        clock?.close()
        clock = null
        clearTimeout(timer)
        quiet()
        p.finish()
      }
    })
  })

  const onMenu = (e: MouseEvent) => {
    e.preventDefault()
    menu = { x: e.clientX, y: e.clientY }
  }
  const pick = (fn: () => void) => () => {
    menu = null
    fn()
  }

  const onClick = (e: MouseEvent) => {
    if (menu) return void (menu = null)
    // a blanked screen comes back on a click; the pen and the laser never turn pages
    if (tools.screen !== 'none') return void (tools.screen = 'none')
    if (tools.tool !== 'arrow') return
    const place = { pages: doc.pages, index, nextIndex, prevIndex, lastViewed, moves }
    const follow = (i: number, how: Nav, linked?: Element) =>
      linked?.hasAttribute('data-zoom') ? zoomInto(i, linked) : go(i, how)
    if (followLink(e.target as Element, { ...place, go: follow })) return
    const on = shownTimeline && triggerAt(e.target as Element, shownTimeline)
    if (shownTimeline && on !== null) {
      fired.push(on)
      ui.talk?.fired(on)
      const steps = firedSteps(shownTimeline, fired, fired.length - 1)
      player?.run(steps)
      return soundSteps(steps)
    }
    // another stop's board in view, where the slide has no element, flies there; Previous
    // comes back along the boards visited (docs/spec/fly-through.md, 11.4)
    if (flyThroughShow && !(e.target as Element).closest?.('[data-el-id]')) {
      const board = flyThroughShow.boardAt(e.clientX, e.clientY)
      if (board !== null && board !== index) {
        const path = [...visited, index]
        go(board, board < index ? 'back' : 'forward')
        visited.push(...path)
        return
      }
    }
    // anywhere on the slide moves on, as PowerPoint (no "back" zone)
    forward()
  }
</script>

<svelte:head>
  {@html trustedHtml(`<style>${ANIMATION_CSS}</style>`)}
</svelte:head>

<div
  bind:this={root}
  role="presentation"
  tabindex="-1"
  class="present-mode"
  class:long
  style:cursor={chrome ? 'default' : 'none'}
  onpointermove={poke}
  onclick={onClick}
  oncontextmenu={onMenu}
>
  {#if hasFlyThrough}
    <!-- the fly-through behind the slides, one layer for the whole show (fly-through.md, 2.4) -->
    <div
      class="fly-through-frame"
      style:width="{doc.width * scale}px"
      style:height="{ph * scale}px"
      style:background={fillToCss(page.background)}
    >
      {#await import('../show/FlyThroughShow.svelte') then { default: FlyThrough }}
        <FlyThrough bind:this={flyThroughShow} {doc} {index} {scale} reduced={motion !== 'full'} />
      {/await}
      {@render slide()}
    </div>
  {:else}
    {@render slide()}
  {/if}
  {#snippet slide()}
    {#key page.id}
      <div
        class="artboard-tr"
        style="direction: ltr; position: relative"
        style:width="{doc.width * scale}px"
        style:height="{ph * scale}px"
        style:visibility={flyThroughPlanes && flyThroughMoving ? 'hidden' : undefined}
        style:animation={zooming && !flyThroughPlanes
          ? transitionAnimation('zoom', ZOOM_MS, transitionMotion)
          : page.transition &&
              !flyThroughPlanes &&
              nav === 'forward' &&
              !(page.transition.effect === 'morph' && morphFrom)
            ? transitionAnimation(
                page.transition.effect,
                page.transition.duration,
                transitionMotion,
                `${documentSeed(doc)}:${page.id}:${show}`,
                page.transition.params,
              )
            : undefined}
      >
        {#if morphFrom && page.transition?.effect === 'morph' && nav === 'forward'}
          {@const from = morphFrom}
          {@const kept = new Set(morphPairs(from, page).map((m) => m.from.id))}
          <!-- Morph: the old slide's other elements fade out under the new one -->
          <div
            data-morph-from
            aria-hidden="true"
            style:position="absolute"
            style:inset="0"
            style:transform="scale({scale})"
            style:transform-origin="0 0"
            style:animation="artboard-tr-dissolve {page.transition.duration}ms ease-in reverse both"
          >
            <PageRenderer
              page={{
                ...from,
                background: 'transparent',
                backgroundImage: undefined,
                elements: from.elements.filter((e) => !kept.has(e.id)),
              }}
              width={doc.width}
              height={ph}
            />
          </div>
        {/if}
        <!-- positioned, so it paints over a Morph's fading layer -->
        <div
          bind:this={pageNode}
          style:position="relative"
          style:transform="scale({scale})"
          style:transform-origin="0 0"
        >
          <PageRenderer
            page={hasFlyThrough
              ? { ...page, background: 'transparent', backgroundImage: undefined }
              : page}
            width={doc.width}
            height={ph}
            number={Math.min(index, count - 1) + 1}
          />
        </div>
        <InkLayer {tools} page={page.id} width={doc.width} height={ph} interactive />
      </div>
    {/key}
  {/snippet}

  {#if rehearsing}
    <!-- Rehearse Timings: this slide's time so far -->
    <div data-rehearse-timer class="rehearse-timer">
      {Math.floor(rehearsed / 60000)}:{String(Math.floor((rehearsed / 1000) % 60)).padStart(2, '0')}
    </div>
  {/if}

  {#if ui.talk}
    <TalkCamera talk={ui.talk} />
    <div class="talk"><TalkMark talk={ui.talk} /></div>
  {/if}

  {#if ended}
    <!-- PowerPoint's end of the show: black, one more click or key to leave -->
    <div data-show-ended class="show-ended">
      {t('End of slide show, click to exit.')}
    </div>
  {/if}

  {#if tools.screen !== 'none'}
    <!-- PowerPoint's black (B) or white (W) screen -->
    <div
      data-show-screen={tools.screen}
      class="screen"
      class:black={tools.screen === 'black'}
    ></div>
  {/if}

  <div
    role="toolbar"
    tabindex="-1"
    class="toolbar"
    class:chrome
    class:beside={isPortraitSlide(doc, page)}
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <button
      type="button"
      aria-label={t('Previous page')}
      onclick={back}
      disabled={prevIndex === index && !page.timeline}
      class="round-btn"
    >
      <Icon icon={ChevronLeft} size={18} mirrors />
    </button>
    <span class="page-count">
      {index + 1} / {count}
    </span>
    <button
      type="button"
      aria-label={t('Next page')}
      onclick={forward}
      disabled={nextIndex === index && !hasBuilds}
      class="round-btn"
    >
      <Icon icon={ChevronRight} size={18} mirrors />
    </button>
    <span class="separator"></span>
    <ShowToolButtons {tools} button="round-btn" pressed="pressed" />
    <span class="separator"></span>
    <button
      type="button"
      data-show-mute
      aria-label={t('Mute sounds')}
      title={t('Mute sounds')}
      aria-pressed={muted}
      onclick={toggleMute}
      class="round-btn show-mute"
      class:pressed={muted}
    >
      <Icon icon={muted ? VolumeOff : Volume2} size={16} />
    </button>
    {#if hasPhoneRemote()}
      <button
        type="button"
        data-show-phone
        aria-label={t('Phone remote')}
        title={t('Phone remote')}
        aria-expanded={phone.shown}
        onclick={phone.toggle}
        class="round-btn show-mute"
        class:pressed={phone.running}><Icon icon={Smartphone} size={16} /></button
      >
    {/if}
    <button
      type="button"
      aria-label={t('Exit presentation')}
      title={t('Exit presentation (Esc)')}
      onclick={exit}
      class="round-btn"
    >
      <Icon icon={X} size={16} />
    </button>
  </div>

  {#if phone.running}
    <LazyPart
      part={lazyParts.presentPhone}
      onfail={phone.close}
      {...{ phone, startedAt, doc, index, ended, tools, step: stepTo, go }}
    />
  {/if}

  {#if menu}
    <div
      role="menu"
      tabindex="-1"
      data-show-menu
      class="show-menu"
      {@attach menuAt({ x: menu.x, y: menu.y })}
      {@attach (node) => node.focus({ preventScroll: true })}
      onclick={(e) => e.stopPropagation()}
      oncontextmenu={(e) => e.preventDefault()}
      onkeydown={(e) => {
        e.stopPropagation()
        menuRowsKey(e, () => (menu = null))
      }}
    >
      {#each [{ label: t('Next'), run: forward }, { label: t('Previous'), run: back }, { label: t('Last Viewed'), run: () => lastViewed !== null && go(lastViewed), disabled: lastViewed === null }, { label: t('See All Slides'), run: () => (grid = true) }, { label: tools.screen === 'black' ? t('Unblack screen') : t('Black screen'), run: () => tools.toggleScreen('black') }, { label: tools.screen === 'white' ? t('Unwhite screen') : t('White screen'), run: () => tools.toggleScreen('white') }, { label: t('End Show'), run: exit }] as item (item.label)}
        <button
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onclick={pick(item.run)}
          class="menu-item">{item.label}</button
        >
      {/each}
    </div>
  {/if}

  {#if grid}
    <ShowGrid
      {doc}
      {index}
      pick={(i) => {
        grid = false
        go(i)
      }}
    />
  {/if}
</div>

<style>
  .present-mode {
    position: fixed;
    inset: 0;
    z-index: 120;
    outline-style: none;
    display: flex;
    justify-content: center;
    background-color: var(--color-show);
    -webkit-user-select: none;
    user-select: none;
    align-items: center;
    overflow: hidden;
  }

  .fly-through-frame {
    position: relative;
  }

  .long {
    align-items: flex-start;
    overflow-x: hidden;
    overflow-y: auto;
  }

  .talk,
  .rehearse-timer {
    position: absolute;
    top: 1rem;
    left: 1rem;
  }

  .rehearse-timer {
    border-radius: 0.5rem;
    background-color: color-mix(in oklab, var(--color-scrim) 90%, transparent);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-on-scrim);
    font-variant-numeric: tabular-nums;
  }

  .show-ended {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    background-color: var(--color-show);
    padding-top: 2rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: color-mix(in oklab, var(--color-on-scrim) 70%, transparent);
  }

  .screen {
    position: absolute;
    inset: 0;
    background-color: var(--color-show-white);
  }

  .black {
    background-color: var(--color-show);
  }

  .toolbar {
    position: absolute;
    bottom: 1.25rem;
    left: 50%;
    display: flex;
    translate: -50% 0;
    align-items: center;
    gap: 0.25rem;
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-scrim) 75%, transparent);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    color: var(--color-on-scrim);
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
    opacity: 0%;
    transition-property: opacity;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .chrome {
    opacity: 100%;
  }

  /* a portrait slide shown whole leaves room at its side, so the toolbar covers none of it */
  @media (min-aspect-ratio: 3/2) {
    .beside {
      left: 1.25rem;
      translate: none;
    }
  }

  /* the toolbar's round buttons; ShowToolButtons gets the same classes */
  .toolbar :global(.round-btn) {
    display: flex;
    height: 2rem;
    width: 2rem;
    align-items: center;
    justify-content: center;
    border-radius: calc(infinity * 1px);
  }

  .toolbar :global(.round-btn.pressed) {
    background-color: color-mix(in oklab, var(--color-on-scrim) 25%, transparent);
  }

  @media (hover: hover) {
    .toolbar :global(.round-btn:hover) {
      background-color: color-mix(in oklab, var(--color-on-scrim) 15%, transparent);
    }
  }

  .page-count {
    min-width: 3.5rem;
    text-align: center;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .separator {
    margin-inline: 0.25rem;
    height: 1rem;
    width: 1px;
    background-color: color-mix(in oklab, var(--color-on-scrim) 25%, transparent);
  }

  .show-mute {
    cursor: pointer;
  }

  .show-menu {
    position: fixed;
    z-index: 10;
    min-width: 13rem;
    border-radius: 8px;
    background-color: color-mix(in oklab, var(--color-scrim) 95%, transparent);
    padding: 4px;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-on-scrim);
    box-shadow: 0 25px 50px -12px var(--ab-black-25);
  }

  .menu-item {
    display: block;
    width: 100%;
    border-radius: 5px;
    padding: 7px 10px;
    font-size: 13px;
    line-height: normal;
    text-align: start;
  }

  @media (hover: hover) {
    .menu-item:hover {
      background-color: color-mix(in oklab, var(--color-on-scrim) 10%, transparent);
    }
  }
</style>
