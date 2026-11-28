<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { ArtboardDocument } from '../../types'
  import type { PlaneShot, FlyThroughKindModule, FlyThroughLayer } from '../../fly-through/kind'
  import type { Track } from '../../fly-through/track'
  import { flyThroughStops } from '../../fly-through/edit'
  import { pageShot } from '../../fly-through/shot'
  import { playFlyThroughMove } from '../../fly-through/play'
  import { revealAt } from '../../fly-through/reveal'
  import FlyThroughBackdrop from '../canvas/FlyThroughBackdrop.svelte'
  import FlyThroughPlanes from './FlyThroughPlanes.svelte'

  /**
   * A deck's fly-through in a show (docs/spec/fly-through.md, 2.4): the live layer behind the
   * slides, mounted once for the whole show; `move` plays the camera from one slide's stop to
   * another's in place of the slide transition, the slides' contents laid out by the kind's
   * planes over it. Loaded with `import()` only for a deck with a fly-through.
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

  const stops = $derived(flyThroughStops(doc))
  const stopOf = (pageIndex: number) => {
    const id = doc.pages[pageIndex]?.id
    return stops.findIndex((s) => s.id === id)
  }
  /** the driver at rest: the shown page's stop (a page that is no stop: the shot's) */
  let rest = $state(untrack(() => pageShot(doc, doc.pages[index]!, 'show')?.t ?? 0))
  const shot = $derived({ flyThrough: doc.flyThrough!, stops, t: rest, mode: 'show' as const })
  let live: { layer: FlyThroughLayer; kind: FlyThroughKindModule; track: Track } | undefined
  let planes = $state.raw<PlaneShot[]>([])
  /** the driver and the track the planes were laid out at (zoom reveal reads them, 11.3) */
  let planesAt = $state.raw<{ t: number; track?: Track }>({ t: 0 })
  let abort: AbortController | undefined

  /**
   * The other stops' planes in view at rest (docs/spec/fly-through.md, 11.4): on a canvas at
   * every stop, on the other kinds at a camera stop; the current slide is the show's own
   */
  const restPlanes = (t: number): PlaneShot[] => {
    if (!live) return []
    const i = Math.round(t)
    const camera = live.track.stops[i]?.stop.camera === true
    if (!camera && live.track.kind !== 'canvas') return []
    return live.kind.planes(live.track, t).filter((p) => p.index !== i)
  }
  const atRest = (t: number) => {
    planes = restPlanes(t)
    planesAt = { t, track: live?.track }
  }

  /** the page of the other stop's plane under a point of the window, topmost first (11.4) */
  export function boardAt(x: number, y: number): number | null {
    const hit = [...(box?.querySelectorAll<HTMLElement>('[data-fly-through-plane]') ?? [])]
      .map((node) => ({ node, z: Number(node.style.zIndex) || 0 }))
      .sort((p, q) => q.z - p.z)
      .find(({ node }) => {
        const r = node.getBoundingClientRect()
        return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
      })
    const id = hit && stops[Number(hit.node.getAttribute('data-fly-through-plane'))]?.id
    const page = id ? doc.pages.findIndex((p) => p.id === id) : -1
    return page >= 0 ? page : null
  }
  let box = $state<HTMLElement>()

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
      atRest(target)
      return
    }
    const controller = (abort = new AbortController())
    await playFlyThroughMove({
      ...live,
      from: a,
      to: b,
      reduced,
      signal: controller.signal,
      onPlanes: (shots, t, view) => {
        // the arriving slide is the show's own once the camera is there
        planes = shots
        planesAt = { t, track: view }
      },
    })
    if (abort !== controller) return
    rest = target
    live.layer.draw(target)
    atRest(target)
  }

  $effect(() => () => abort?.abort())
</script>

<div
  bind:this={box}
  class="fly-through-show"
  aria-hidden="true"
  style:width="{doc.width}px"
  style:height="{doc.height}px"
  style:transform="scale({scale})"
>
  <FlyThroughBackdrop
    {shot}
    width={doc.width}
    height={doc.height}
    onlayer={(layer, kind, track) => {
      live = { layer, kind, track }
      if (!abort || abort.signal.aborted) atRest(rest)
    }}
  />
  {#if planes.length}
    <FlyThroughPlanes
      {doc}
      {stops}
      {planes}
      reveal={(i) => (planesAt.track ? revealAt(planesAt.track, planesAt.t, i) : 1)}
    />
  {/if}
</div>

<style>
  .fly-through-show {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
    pointer-events: none;
  }
</style>
