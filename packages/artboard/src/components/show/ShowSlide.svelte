<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import { transitionAnimation } from '../../animation/keyframes'
  import { artboardPlayer, type Player } from '../../animation/player'
  import { livePieces } from '../../animation/pieces'
  import { documentSeed } from '../../animation/random'
  import type { MotionLevel } from '../../animation/reduce'
  import { provideShowMedia } from '../../media/playing.svelte'
  import { provideLiveLightFields } from '../../lightfield/live.svelte'
  import { pageHeight } from '../../utils/pages'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import { showTimeline, type ShowStep } from './stage'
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
    /** the page's automatic steps have played */
    onplayed?: () => void
    children?: Snippet
  } = $props()

  provideShowMedia({
    get muted() {
      return silent
    },
  })
  // light fields play live at the show's level (docs/spec/editors/design-objects.md, Light fields)
  provideLiveLightFields(() => motion)
  const page = $derived(step.doc.pages[step.index]!)
  const height = $derived(pageHeight(step.doc, page))
  let node = $state<HTMLElement>()
  let player: Player | null = null
  let played = 0

  /**
   * a deck's continuous stage (docs/spec/fly-through.md, 2.4): its move replaces the slide
   * transition, in every window from the same step; the builds start once it has arrived
   */
  const staged = $derived(!!step.doc.stage && step.doc.kind === 'deck')
  let stageShow = $state<FlyThroughShow>()
  let arrival: Promise<void> | null = null
  let stageMoving = $state(false)
  let shownIndex = untrack(() => step.index)
  $effect.pre(() => {
    const to = step.index
    untrack(() => {
      const from = shownIndex
      shownIndex = to
      if (!staged || !stageShow || from === to) return
      const done = (arrival = stageShow.move(from, to))
      stageMoving = true
      void done.then(() => arrival === done && (stageMoving = false))
    })
  })

  // a new page: start it hidden and play it in, or show it finished when coming back to it
  $effect(() => {
    const el = node
    if (!el) return
    return untrack(() => {
      const p = artboardPlayer(el, showTimeline(step.doc, page, motion), livePieces)
      let stopped = false
      player = p
      if (step.nav === 'back') {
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
      while (played < step.clicks && p.next()) played++
      return () => {
        stopped = true
        player = null
        p.finish()
      }
    })
  })
  // the next click build, in every window at once
  $effect(() => {
    const clicks = step.clicks
    untrack(() => {
      while (player && played < clicks && player.next()) played++
    })
  })
</script>

{#if staged}
  <!-- the stage behind the slides, one layer for the whole show -->
  <div
    style:position="relative"
    style:width="{step.doc.width * scale}px"
    style:height="{height * scale}px"
    style:background={fillToCss(page.background)}
  >
    {#await import('./FlyThroughShow.svelte') then { default: Stage }}
      <Stage
        bind:this={stageShow}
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
      style:position="relative"
      style:width="{step.doc.width * scale}px"
      style:height="{height * scale}px"
      style:visibility={stageMoving ? 'hidden' : undefined}
      style:animation={page.transition && !staged && step.nav === 'forward'
        ? transitionAnimation(
            page.transition.effect,
            page.transition.duration,
            motion,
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
          page={staged ? { ...page, background: 'transparent', backgroundImage: undefined } : page}
          width={step.doc.width}
          {height}
          number={step.index + 1}
        />
      </div>
      {@render children?.()}
    </div>
  {/key}
{/snippet}
