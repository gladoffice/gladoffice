<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import { transitionAnimation } from '../../animation/keyframes'
  import { artboardPlayer, type Player } from '../../animation/player'
  import { livePieces } from '../../animation/pieces'
  import type { Step, Timeline } from '../../animation/timeline'
  import { documentSeed } from '../../animation/random'
  import type { MotionLevel } from '../../animation/reduce'
  import { provideShowMedia } from '../../media/playing.svelte'
  import { provideLiveLightFields } from '../../lightfield/live.svelte'
  import { pageHeight } from '../../utils/pages'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import { firedSteps, showTimeline, ZOOM_MS, type ShowStep } from './stage'
  import type { ShowClips } from './show-clips'
  import { playMoment, withoutClips } from './slide-clock'
  import { slidesOf } from '../../fly-through/slides'
  import type FlyThroughShow from './FlyThroughShow.svelte'
  import { fillToCss } from '../../utils/fills'

  /**
   * One window's slide in presenter view (docs/spec/editors.md, Presenter view): the page
   * comes in with its transition and plays its automatic steps, then each click build as
   * `step.clicks` counts up; going back shows it finished. The presenter's slide and the
   * audience's play the same timeline on the same player, step by step together.
   */
  let {
    step,
    motion,
    show,
    scale,
    silent = false,
    clips,
    onplayed,
    children,
  }: {
    step: ShowStep
    motion: MotionLevel
    /** the show's number in the session (a `random` transition picks from it) */
    show: number
    scale: number
    /** its clips play without sound (another window has the sound) */
    silent?: boolean
    /** its clips and the other window's play as one */
    clips?: ShowClips
    /** the page's automatic steps have played; with a timeline: the page has come in */
    onplayed?: () => void
    children?: Snippet
  } = $props()

  provideShowMedia({
    get muted() {
      return silent
    },
    join: (id, player) => clips?.join(id, player, silent),
  })
  /** the silent window's timeline commands no clip: its copies follow the other window's */
  const timeline = () => {
    const all = showTimeline(step.doc, page, motion)
    if (!silent) return all
    const still = (steps: Step[]) => steps.map((s) => (s.kind === 'media' ? { ...s, id: '' } : s))
    const triggers = all.triggers?.map((t) => ({ ...t, clicks: t.clicks.map(still) }))
    return { ...all, auto: still(all.auto), clicks: all.clicks.map(still), triggers }
  }
  // light fields play live at the show's level (docs/spec/editors/design-objects.md, Light fields)
  provideLiveLightFields(() => motion)
  const page = $derived(step.doc.pages[step.index]!)
  const height = $derived(pageHeight(step.doc, page))
  let node = $state<HTMLElement>()
  let player: Player | null = null
  let shown: Timeline
  let played = 0
  let ran = 0
  /** play the clicks this window's slide has not played yet */
  const catchUp = () => {
    while (player && played < step.clicks && player.next()) played++
    const fired = step.fired ?? []
    while (player && ran < fired.length) player.run(firedSteps(shown, fired, ran++))
  }

  /**
   * a deck's fly-through (docs/spec/fly-through.md, 2.4): its move replaces the slide
   * transition, in every window from the same step; the builds start once it has arrived
   */
  const hasFlyThrough = $derived(!!step.doc.flyThrough && step.doc.kind === 'deck')
  const flatSlides = $derived(slidesOf(step.doc.flyThrough) === 'flat')
  const flyThroughPlanes = $derived(hasFlyThrough && !flatSlides)
  const transitionMotion = $derived(flatSlides && motion !== 'full' ? 'off' : motion)
  let flyThroughShow = $state<FlyThroughShow>()
  let arrival: Promise<void> | null = null
  let flyThroughMoving = $state(false)
  let shownIndex = untrack(() => step.index)
  $effect.pre(() => {
    const to = step.index
    untrack(() => {
      const from = shownIndex
      shownIndex = to
      if (!hasFlyThrough || !flyThroughShow || from === to) return
      const done = flyThroughShow.move(from, to)
      if (flyThroughPlanes) {
        arrival = done
        flyThroughMoving = true
        void done.then(() => arrival === done && (flyThroughMoving = false))
      }
    })
  })

  // a new page: start it hidden and play it in, or show it finished when coming back to it
  $effect(() => {
    const el = node
    if (!el) return
    return untrack(() => {
      shown = timeline()
      const timed = !!page.timeline
      const p = artboardPlayer(el, withoutClips(page, shown), livePieces)
      let stopped = false
      player = p
      if (timed) {
        p.reset()
        void (arrival ?? Promise.resolve()).then(() => {
          if (stopped) return
          void p.playAuto()
          p.seek(0)
          ready = true
          if (step.clock) moment()
          else onplayed?.()
        })
      } else if (step.nav === 'back') {
        p.finish()
        onplayed?.()
      } else {
        p.reset()
        void (arrival ?? Promise.resolve()).then(async () => {
          if (stopped) return
          await p.playAuto()
          if (!stopped) onplayed?.()
        })
      }
      // builds already played when this window's slide was drawn
      played = 0
      ran = 0
      catchUp()
      return () => {
        stopped = true
        ready = false
        unclip()
        player = null
        p.finish()
      }
    })
  })
  /** the slide's clock has a player to move */
  let ready = false
  let unclip = () => {}
  const moment = () => {
    if (!ready || !node || !player || !step.clock) return
    unclip()
    unclip = playMoment(node, player, page, shown, step.clock, silent)
  }
  $effect(() => {
    void step.clock
    untrack(moment)
  })
  // the next click build, in every window at once
  $effect(() => {
    void step.clicks
    void step.fired
    untrack(catchUp)
  })
</script>

{#if hasFlyThrough}
  <!-- the fly-through behind the slides, one layer for the whole show -->
  <div
    style:position="relative"
    style:width="{step.doc.width * scale}px"
    style:height="{height * scale}px"
    style:background={fillToCss(page.background)}
  >
    {#await import('./FlyThroughShow.svelte') then { default: FlyThrough }}
      <FlyThrough
        bind:this={flyThroughShow}
        doc={step.doc}
        index={step.index}
        {scale}
        reduced={motion !== 'full'}
      />
    {/await}
    {@render slide()}
  </div>
{:else}
  {@render slide()}
{/if}

{#snippet slide()}
  {#key `${step.index}:${page.id}`}
    <div
      class="artboard-tr"
      style:direction="ltr"
      style:position="relative"
      style:width="{step.doc.width * scale}px"
      style:height="{height * scale}px"
      style:visibility={flyThroughPlanes && flyThroughMoving ? 'hidden' : undefined}
      style:animation={step.zoomed && !flyThroughPlanes
        ? transitionAnimation('zoom', ZOOM_MS, transitionMotion)
        : page.transition && !flyThroughPlanes && step.nav === 'forward'
          ? transitionAnimation(
              page.transition.effect,
              page.transition.duration,
              transitionMotion,
              `${documentSeed(step.doc)}:${page.id}:${show}`,
              page.transition.params,
            )
          : undefined}
    >
      <div
        bind:this={node}
        data-show-slide
        style:position="relative"
        style:transform="scale({scale})"
        style:transform-origin="0 0"
      >
        <PageRenderer
          page={hasFlyThrough
            ? { ...page, background: 'transparent', backgroundImage: undefined }
            : page}
          width={step.doc.width}
          {height}
          number={step.index + 1}
        />
      </div>
      {@render children?.()}
    </div>
  {/key}
{/snippet}
