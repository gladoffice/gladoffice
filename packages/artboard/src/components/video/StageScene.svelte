<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { artboardPlayer, type Player } from '../../animation/player'
  import { livePieces } from '../../animation/pieces'
  import type { Timeline } from '../../animation/timeline'
  import { provideShowMedia, provideSlotHints } from '../../media/playing.svelte'
  import type { Page } from '../../types'
  import PageRenderer from '../canvas/PageRenderer.svelte'
  import { syncStageMedia } from './stage-media'
  import { stageLightFields } from '../../video/stage-lightfield'
  import { stageModels } from './stage-model3d'
  import { provideCodeClock } from '../../code/context'
  import { timeline as view } from './state.svelte'

  /**
   * One scene on the preview stage: the show's renderer and player, at `local` ms on the
   * scene's clock (the player's `seek`), or playing on from there. The timeline is the
   * video plan's (export/video/plan.ts), so the stage shows the frames the export draws.
   */
  let {
    page,
    timeline,
    width,
    height,
    scale,
    local,
    playing,
    number,
    animation,
    plane,
    revealIds,
    revealShare = 1,
    without,
  }: {
    page: Page
    timeline: Timeline
    width: number
    height: number
    scale: number
    local: number
    playing: boolean
    number: number
    /** the transition it comes in with, as a CSS animation placed at `local` */
    animation?: string
    /** its place in a fly-through's move (fly-through.md, 2.7): screen px, origin its top left */
    plane?: { transform: string; opacity: number; z: number }
    /** the export plan's revealing elements and their share at this camera position */
    revealIds?: readonly string[]
    revealShare?: number
    /** elements drawn elsewhere for now */
    without?: readonly string[] | undefined
  } = $props()

  provideSlotHints()
  // code elements draw the stage's moment (docs/spec/code-layer.md, 6, Video)
  provideCodeClock({ time: () => Math.max(0, local) / 1000 })
  provideShowMedia({
    get muted() {
      return view.muted
    },
  })

  let node = $state<HTMLElement>()
  let player: Player | null = null
  let revealLayers = $state.raw<HTMLElement[]>([])

  $effect(() => {
    const el = node
    const ids = revealIds
    if (!el) return
    return untrack(() => {
      // Wrap before the player mounts its effects. Its opacity keyframes replace the element's
      // own opacity, so the camera multiplies that result on a separate layer as export does.
      const layers: HTMLElement[] = []
      if (ids?.length) {
        const revealing = new Set(ids)
        for (const target of el.querySelectorAll<HTMLElement>('[data-el-id]')) {
          if (!revealing.has(target.dataset.elId!)) continue
          const layer = el.ownerDocument.createElement('div')
          target.before(layer)
          layer.append(target)
          layers.push(layer)
        }
      }
      revealLayers = layers
      const p = artboardPlayer(el, timeline, livePieces)
      player = p
      p.reset()
      void p.playAuto()
      p.seek(Math.max(0, local))
      if (playing) p.resume()
      return () => {
        player = null
        p.cancel()
        for (const layer of layers) layer.replaceWith(...layer.childNodes)
      }
    })
  })
  $effect(() => {
    const whole = revealShare >= 1
    for (const layer of revealLayers) {
      layer.style.display = whole ? 'contents' : ''
      layer.style.opacity = whole ? '' : String(revealShare)
    }
  })
  $effect(() => {
    const gone = (without ?? []).flatMap(
      (id) => node?.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(id)}"]`) ?? [],
    )
    for (const el of gone) el.dataset.drawnAbove = ''
    return () => {
      for (const el of gone) delete el.dataset.drawnAbove
    }
  })
  // paused: the frame at the playhead; playing: on from where it stands
  $effect(() => {
    const at = local
    if (!playing) untrack(() => player?.seek(Math.max(0, at)))
  })
  $effect(() => {
    if (!playing) return
    untrack(() => {
      player?.seek(Math.max(0, local))
      player?.resume()
    })
  })
  // the clips: seeked to the moment the export draws, playing while the preview does
  $effect(() => {
    const at = Math.max(0, local)
    const opts = { playing, muted: view.muted }
    untrack(() => node && syncStageMedia(node, page, timeline, at, opts))
  })
  // the 3D clips (video.md, 12): drawn at the stage's time over their posters
  const models = stageModels()
  $effect(() => {
    const at = Math.max(0, local)
    const s = scale
    untrack(() => node && models.sync(node, page, at, s))
  })
  $effect(() => () => models.close())
  // the light fields (video.md, 14): drawn at their clock for the stage's time
  const fields = stageLightFields()
  $effect(() => {
    const at = Math.max(0, local)
    const s = scale
    untrack(() => node && fields.sync(node, page, at, s))
  })
  $effect(() => () => fields.close())
</script>

<div
  class="stage-scene"
  data-stage-scene={page.id}
  style:width="{width * scale}px"
  style:height="{height * scale}px"
  style:animation
  style:transform={plane?.transform}
  style:transform-origin={plane ? '0 0' : undefined}
  style:opacity={plane?.opacity}
  style:z-index={plane?.z}
>
  <div
    bind:this={node}
    style:position="relative"
    style:transform="scale({scale})"
    style:transform-origin="0 0"
  >
    <PageRenderer {page} {width} {height} {number} />
  </div>
</div>

<style>
  .stage-scene {
    direction: ltr;
    position: absolute;
    top: 0;
    left: 0;
  }

  /* the player sets an element's own visibility */
  :global([data-drawn-above]) {
    visibility: hidden !important;
  }
</style>
