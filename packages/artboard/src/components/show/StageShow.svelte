<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { ArtboardDocument } from '../../types'
  import type { PlaneShot, StageKindModule, StageLayer } from '../../stage/kind'
  import type { Track } from '../../stage/track'
  import { stageStops } from '../../stage/edit'
  import { pageShot } from '../../stage/shot'
  import { playStageMove } from '../../stage/play'
  import StageBackdrop from '../canvas/StageBackdrop.svelte'
  import StagePlanes from './StagePlanes.svelte'

  /**
   * A deck's stage in a show (docs/spec/slides-stage.md, 2.4): the live layer behind the
   * slides, mounted once for the whole show; `move` plays the camera from one slide's stop to
   * another's in place of the slide transition, the slides' contents laid out by the kind's
   * planes over it. Loaded with `import()` only for a deck with a stage.
   */
  let {
    doc,
    index,
    scale,
    reduced,
  }: {
    doc: ArtboardDocument
    /** the page shown at rest */
    index: number
    scale: number
    /** a cut instead of a move: reduced motion, or Motion set to Reduced or Off */
    reduced: boolean
  } = $props()

  const stops = $derived(stageStops(doc))
  const stopOf = (pageIndex: number) => {
    const id = doc.pages[pageIndex]?.id
    return stops.findIndex((s) => s.id === id)
  }
  /** the driver at rest: the shown page's stop (a page that is no stop: the shot's) */
  let rest = $state(untrack(() => pageShot(doc, doc.pages[index]!, 'show')?.t ?? 0))
  const shot = $derived({ stage: doc.stage!, stops, t: rest, mode: 'show' as const })
  let live: { layer: StageLayer; kind: StageKindModule; track: Track } | undefined
  let planes = $state.raw<PlaneShot[]>([])
  let moving = $state(false)
  let abort: AbortController | undefined

  /**
   * play the move from page `from` to page `to`; resolves when it has arrived (at once for a
   * cut, or when the layer is not mounted yet)
   */
  export async function move(from: number, to: number): Promise<void> {
    abort?.abort()
    const a = stopOf(from)
    const b = stopOf(to)
    const target = b >= 0 ? b : (pageShot(doc, doc.pages[to]!, 'show')?.t ?? 0)
    if (!live || a < 0 || b < 0 || a === b || reduced) {
      rest = target
      return
    }
    const controller = (abort = new AbortController())
    moving = true
    await playStageMove({
      ...live,
      from: a,
      to: b,
      reduced,
      signal: controller.signal,
      onPlanes: (shots) => (planes = shots),
    })
    if (abort !== controller) return
    rest = target
    live.layer.draw(target)
    moving = false
    planes = []
  }

  $effect(() => () => abort?.abort())
</script>

<div
  class="stage-show"
  aria-hidden="true"
  style:width="{doc.width}px"
  style:height="{doc.height}px"
  style:transform="scale({scale})"
>
  <StageBackdrop
    {shot}
    width={doc.width}
    height={doc.height}
    onlayer={(layer, kind, track) => (live = { layer, kind, track })}
  />
  {#if moving}
    <StagePlanes {doc} {stops} {planes} kind={doc.stage!.kind} />
  {/if}
</div>

<style>
  .stage-show {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    pointer-events: none;
  }
</style>
