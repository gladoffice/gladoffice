<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts" module>
  /** how many shows have started (a `random` transition differs from show to show) */
  const shows = { count: 0 }
  /** the show's Mute toggle lasts for the session (docs/spec/sound-effects.md) */
  const session = { muted: false }
</script>

<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { untrack } from 'svelte'
  import { ChevronLeft, ChevronRight, Volume2, VolumeX, X } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight, showOrder, stepShown } from '../../utils/pages'
  import { safeLinkUrl } from '../../utils/links'
  import { sectionRanges } from '../../sections/sections'
  import { ANIMATION_CSS, transitionAnimation } from '../../animation/keyframes'
  import { artboardPlayer } from '../../animation/player'
  import { livePieces } from '../../animation/pieces'
  import { buildTimeline, pageContext, type Step, type Timeline } from '../../animation/timeline'
  import { boundLoops } from '../../animation/bounded'
  import { policyMotionLevel, reduceTimeline } from '../../animation/reduce'
  import { documentSeed } from '../../animation/random'
  import { morphPairs, playMorph } from '../../animation/morph'
  import { createSoundPlayer } from '../../sound/player'
  import { documentSounds, stepSounds } from '../../sound/sounds'
  import type { Page } from '../../types'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import { provideEmbedLive } from '../../embed/preview.svelte'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import InkLayer from '../show/InkLayer.svelte'
  import { ShowTools, showMove } from '../show/tools.svelte'
  import ShowToolButtons from '../show/ShowToolButtons.svelte'
  import Icon from '../ui/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import { choiceDialog } from '../overlays.svelte'

  /**
   * Full-screen presenter: one page at a time, scaled to fit.
   * → / Space / PageDown / click = next build or page · ← / PageUp = back (shown finished)
   * · Home/End · Esc = exit. Entrance animations, click builds, page transitions and links play.
   * The pen, the laser pointer and a black or white screen work as in PowerPoint.
   */
  type Nav = 'forward' | 'back'
  // an embed loads in the show when it is clicked (docs/spec/editors.md, Embeds)
  provideEmbedLive('show')

  /** a custom show plays only its slides, in its order, from its first */
  const order = untrack(() => showOrder(editor.doc, ui.customShow))
  let index = $state(order?.[0] ?? untrack(() => editor.pageIndex))
  // however the show ends, the next one plays every slide again
  $effect(() => () => {
    ui.customShow = null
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

  const doc = $derived(editor.doc)
  const count = $derived(doc.pages.length)
  const page = $derived(doc.pages[Math.min(index, count - 1)])
  const ph = $derived(pageHeight(doc, page))
  // long web pages fit the width and scroll; everything else fits the screen
  const long = $derived(ph / doc.width > (size.h / size.w) * 1.6)
  const scale = $derived(long ? size.w / doc.width : Math.min(size.w / doc.width, size.h / ph))
  const hasBuilds = $derived(buildTimeline(page).clicks.length > 0)

  /**
   * the motion level, read when the show starts: the document's motion policy, else the
   * viewer's own (docs/spec/motion.md, 1.5 and 9.26)
   */
  const motion = policyMotionLevel(editor.doc.motion?.policy)
  /** shows started in this session: `random` transitions pick from it (motion.md, 1.7) */
  const show = ++shows.count

  // transition and effect sounds (docs/spec/sound-effects.md, Playing in Present)
  const sounds = createSoundPlayer()
  let muted = $state(session.muted)
  sounds.muted = session.muted
  const toggleMute = () => {
    muted = !muted
    session.muted = muted
    sounds.muted = muted
    if (!muted) sounds.prepare(documentSounds(doc).values())
  }
  /** the deck's sounds by key, as the timeline names them */
  const soundByKey = $derived(documentSounds(doc))
  /** the effect sounds waiting to start; a new page or the end of the show drops them */
  let soundTimers: ReturnType<typeof setTimeout>[] = []
  const quiet = () => {
    for (const t of soundTimers) clearTimeout(t)
    soundTimers = []
  }
  /** each sounding step of a group as it starts (without motion, none: nothing animates) */
  const soundSteps = (steps: Step[] | undefined) => {
    if (!steps || motion === 'off') return
    for (const { at, key } of stepSounds(steps))
      soundTimers.push(setTimeout(() => sounds.play(soundByKey.get(key)), at))
  }
  /** the click group the next forward plays */
  let clickAt = 0
  let shownTimeline: Timeline | null = null
  $effect(() => {
    untrack(() => sounds.prepare(documentSounds(editor.doc).values()))
    return () => sounds.close()
  })

  const exit = () => {
    // once: leaving full screen after the page's own Esc comes back here
    if (!ui.presenting) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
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
      }).then((answer) => {
        if (answer === 'keep') editor.setPageTimings(times)
      })
    }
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
  const returns: { to: number; after: number }[] = []
  /** this turn zooms into its slide */
  let zooming = $state(false)
  /** the slide a Morph comes from, while it plays */
  let morphFrom = $state.raw<Page | null>(null)
  const go = (i: number, how: Nav = i < index ? 'back' : 'forward') => {
    record()
    const next = Math.max(0, Math.min(count - 1, i))
    ended = false
    morphFrom =
      how === 'forward' && next !== index && doc.pages[next]?.transition?.effect === 'morph'
        ? page
        : null
    if (next !== index) lastViewed = index
    nav = how
    zooming = false
    index = next
  }
  /** follow a zoom: into its slide (or its section's first), coming back when it returns */
  const zoomInto = (i: number, zoom: HTMLElement) => {
    const range = sectionRanges(doc).find(
      (r) => r.section.id === zoom.getAttribute('data-zoom-section'),
    )
    const after = zoom.getAttribute('data-zoom') === 'section' ? (range?.pages.at(-1) ?? i) : i
    if (zoom.hasAttribute('data-zoom-return')) returns.push({ to: index, after })
    go(i, 'forward')
    zooming = true
  }
  /** the next or previous page the talk shows (hidden slides are skipped) */
  const nextIndex = $derived(stepShown(doc.pages, index, 1, order))
  const prevIndex = $derived(stepShown(doc.pages, index, -1, order))
  /** the next click build, or the next page once the builds are used up */
  const forward = () => {
    if (ended) return exit()
    if (player?.next()) {
      soundSteps(shownTimeline?.clicks[clickAt++])
      return
    }
    // the end of a zoom's slide or section: back to the zoom's slide, shown finished
    const back = returns.at(-1)
    if (back && back.after === index) {
      returns.pop()
      return go(back.to, 'back')
    }
    if (nextIndex !== index) go(nextIndex, 'forward')
    else ended = true
  }
  const back = () => {
    if (ended) ended = false
    else if (prevIndex !== index) go(prevIndex, 'back')
  }

  const poke = () => {
    chrome = true
    clearTimeout(hideTimer)
    hideTimer = setTimeout(() => (chrome = false), 2200)
  }

  $effect(() => {
    // Reading View plays in the window; the show takes the screen
    if (!ui.reading) root.requestFullscreen?.().catch(() => undefined)
    poke()
    const onResize = () => (size = { w: window.innerWidth, h: window.innerHeight })
    // leaving fullscreen with the browser's own Esc ends the presentation, as Esc does
    const onFs = () => {
      if (!document.fullscreenElement) exit()
    }
    const onKey = (e: KeyboardEvent) => {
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
      const move = showMove(e.key)
      if (!move) return
      ;({
        next: forward,
        previous: back,
        first: () => go(stepShown(doc.pages, -1, 1, order)),
        last: () => go(stepShown(doc.pages, doc.pages.length, -1, order), 'back'),
        end: exit,
      })[move]()
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('resize', onResize)
    document.addEventListener('fullscreenchange', onFs)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('resize', onResize)
      document.removeEventListener('fullscreenchange', onFs)
      window.removeEventListener('keydown', onKey, true)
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
      const timeline = reduceTimeline(
        boundLoops(buildTimeline(page, pageContext(doc, page))),
        motion,
      )
      const p = artboardPlayer(node, timeline, livePieces)
      player = p
      quiet()
      shownTimeline = timeline
      clickAt = 0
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
          if (tools.tool !== 'arrow' || tools.screen !== 'none' || menu || grid) return tick()
          forward()
          // still on this slide (a build played): wait again
          if (index === shown && !ended) tick()
        }, ms)
      }
      if (nav === 'back') {
        p.finish()
        tick()
      } else {
        p.reset()
        soundSteps(timeline.auto)
        void p.playAuto().then(() => tick(Math.max(0, (wait ?? 0) - (Date.now() - appeared))))
      }
      return () => {
        stopped = true
        clearTimeout(timer)
        quiet()
        p.finish()
      }
    })
  })

  const onMenu = (e: MouseEvent) => {
    e.preventDefault()
    menu = {
      x: Math.min(e.clientX, window.innerWidth - 220),
      y: Math.min(e.clientY, window.innerHeight - 300),
    }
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
    const linked = (e.target as HTMLElement).closest?.('[data-link-page],[data-link-url]')
    const target = linked?.getAttribute('data-link-page')
    const url = linked?.getAttribute('data-link-url')
    if (target) {
      const i = doc.pages.findIndex((p) => p.id === target)
      // a link to a deleted page is ignored
      if (i >= 0 && linked?.hasAttribute('data-zoom')) return zoomInto(i, linked as HTMLElement)
      if (i >= 0) return go(i, 'forward')
    } else if (url) {
      const safe = safeLinkUrl(url)
      if (safe) window.open(safe, '_blank', 'noopener')
      return
    }
    // left part goes back, the rest forward (like most slide viewers)
    if (e.clientX < window.innerWidth * 0.3) back()
    else forward()
  }

  const ROUND_BTN = 'flex h-8 w-8 items-center justify-center rounded-full hover:bg-on-scrim/15'
</script>

<svelte:head>
  {@html trustedHtml(`<style>${ANIMATION_CSS}</style>`)}
</svelte:head>

<div
  bind:this={root}
  role="presentation"
  class="fixed inset-0 z-[120] flex select-none justify-center bg-show {long
    ? 'items-start overflow-y-auto overflow-x-hidden'
    : 'items-center overflow-hidden'}"
  style:cursor={chrome ? 'default' : 'none'}
  onpointermove={poke}
  onclick={onClick}
  oncontextmenu={onMenu}
>
  {#key page.id}
    <div
      class="artboard-tr"
      style:position="relative"
      style:width="{doc.width * scale}px"
      style:height="{ph * scale}px"
      style:animation={zooming
        ? transitionAnimation('zoom', 700, motion)
        : page.transition && nav === 'forward' && !(page.transition.effect === 'morph' && morphFrom)
          ? transitionAnimation(
              page.transition.effect,
              page.transition.duration,
              motion,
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
          {page}
          width={doc.width}
          height={ph}
          number={Math.min(index, count - 1) + 1}
        />
      </div>
      <InkLayer {tools} page={page.id} width={doc.width} height={ph} interactive />
    </div>
  {/key}

  {#if rehearsing}
    <!-- Rehearse Timings: this slide's time so far -->
    <div
      data-rehearse-timer
      class="absolute left-4 top-4 rounded-lg bg-scrim/90 px-3 py-1.5 text-sm tabular-nums text-on-scrim"
    >
      {Math.floor(rehearsed / 60000)}:{String(Math.floor((rehearsed / 1000) % 60)).padStart(2, '0')}
    </div>
  {/if}

  {#if ended}
    <!-- PowerPoint's end of the show: black, one more click or key to leave -->
    <div
      data-show-ended
      class="absolute inset-0 flex items-start justify-center bg-show pt-8 text-sm text-on-scrim/70"
    >
      {t('End of slide show, click to exit.')}
    </div>
  {/if}

  {#if tools.screen !== 'none'}
    <!-- PowerPoint's black (B) or white (W) screen -->
    <div
      data-show-screen={tools.screen}
      class="absolute inset-0 {tools.screen === 'black' ? 'bg-show' : 'bg-show-white'}"
    ></div>
  {/if}

  <div
    role="toolbar"
    tabindex="-1"
    class="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-scrim/75 px-2 py-1 text-on-scrim shadow-lg backdrop-blur transition-opacity {chrome
      ? 'opacity-100'
      : 'opacity-0'}"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <button
      type="button"
      aria-label={t('Previous page')}
      onclick={back}
      disabled={prevIndex === index}
      class={ROUND_BTN}
    >
      <Icon icon={ChevronLeft} size={18} />
    </button>
    <span class="min-w-14 text-center text-xs font-semibold tabular-nums">
      {index + 1} / {count}
    </span>
    <button
      type="button"
      aria-label={t('Next page')}
      onclick={forward}
      disabled={nextIndex === index && !hasBuilds}
      class={ROUND_BTN}
    >
      <Icon icon={ChevronRight} size={18} />
    </button>
    <span class="mx-1 h-4 w-px bg-on-scrim/25"></span>
    <ShowToolButtons {tools} button={ROUND_BTN} pressed="bg-on-scrim/25" />
    <span class="mx-1 h-4 w-px bg-on-scrim/25"></span>
    <button
      type="button"
      data-show-mute
      aria-label={t('Mute sounds')}
      title={t('Mute sounds')}
      aria-pressed={muted}
      onclick={toggleMute}
      class="{ROUND_BTN} cursor-pointer {muted ? 'bg-on-scrim/25' : ''}"
    >
      <Icon icon={muted ? VolumeX : Volume2} size={16} />
    </button>
    <button
      type="button"
      aria-label={t('Exit presentation')}
      title={t('Exit presentation (Esc)')}
      onclick={exit}
      class={ROUND_BTN}
    >
      <Icon icon={X} size={16} />
    </button>
  </div>

  {#if menu}
    <div
      role="menu"
      tabindex="-1"
      data-show-menu
      class="absolute z-10 min-w-52 rounded-xl bg-scrim/95 py-1 text-sm text-on-scrim shadow-2xl"
      style:left="{menu.x}px"
      style:top="{menu.y}px"
      onclick={(e) => e.stopPropagation()}
      oncontextmenu={(e) => e.preventDefault()}
      onkeydown={(e) => e.stopPropagation()}
    >
      {#each [{ label: t('Next'), run: forward }, { label: t('Previous'), run: back }, { label: t('Last Viewed'), run: () => lastViewed !== null && go(lastViewed), disabled: lastViewed === null }, { label: t('See All Slides'), run: () => (grid = true) }, { label: tools.screen === 'black' ? t('Unblack screen') : t('Black screen'), run: () => tools.toggleScreen('black') }, { label: tools.screen === 'white' ? t('Unwhite screen') : t('White screen'), run: () => tools.toggleScreen('white') }, { label: t('End Show'), run: exit }] as item (item.label)}
        <button
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onclick={pick(item.run)}
          class="block w-full px-4 py-1.5 text-left hover:bg-on-scrim/10">{item.label}</button
        >
      {/each}
    </div>
  {/if}

  {#if grid}
    <!-- See All Slides: pick one -->
    <div
      data-show-grid
      role="dialog"
      tabindex="-1"
      aria-label={t('See All Slides')}
      class="artboard-scroll absolute inset-0 z-10 grid auto-rows-min grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4 overflow-y-auto bg-scrim/95 p-8"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      {#each doc.pages as p, i (p.id)}
        <button
          type="button"
          aria-label={t('Slide {n} of {count}', { n: i + 1, count })}
          aria-current={i === index}
          onclick={() => {
            grid = false
            go(i)
          }}
          class="rounded {i === index ? 'outline outline-2 outline-brand-400' : ''} {p.hidden
            ? 'opacity-50'
            : ''}"
        >
          <PageThumbnail
            page={p}
            width={doc.width}
            height={pageHeight(doc, p)}
            targetWidth={200}
            number={i + 1}
          />
          <span class="mt-1 block text-xs text-on-scrim/70">{i + 1}</span>
        </button>
      {/each}
    </div>
  {/if}
</div>
