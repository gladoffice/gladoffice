<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { FlyThroughShot } from '../../fly-through/shot'
  import {
    PHONE_QUERY,
    type FlyThroughKindModule,
    type FlyThroughLayer,
  } from '../../fly-through/kind'
  import type { Track } from '../../fly-through/track'
  import { loadFlyThroughStack } from '../../fly-through/load-art'
  import { slidesOf } from '../../fly-through/slides'
  import { flyThroughStill } from '../../fly-through/still'
  import { flyThroughTrack } from '../../fly-through/track'
  import { setFlyThroughFaces } from '../../fly-through/faces'
  import { flyThroughView } from '../fly-through/state.svelte'

  /**
   * The fly-through behind a page's elements (docs/spec/fly-through.md, 2.3): the kind's
   * still in `still` mode, its live layer at the shot's t otherwise; a kind that shows stills
   * on phones draws the still at the nearest stop there instead (2.6). Loaded with `import()`
   * only when a host gives PageRenderer a shot; locked, it takes no pointer events.
   */
  let {
    shot: restingShot,
    width,
    height,
    onlayer,
  }: {
    shot: FlyThroughShot
    width: number
    height: number
    /** the live layer once mounted (Present drives its moves) */
    onlayer?: (layer: FlyThroughLayer, kind: FlyThroughKindModule, track: Track) => void
  } = $props()

  const layerPreview = $derived(restingShot.mode === 'edit' ? flyThroughView.layerPreview : null)
  const shot = $derived.by((): FlyThroughShot => {
    const layers = restingShot.flyThrough.layers
    if (!layerPreview || !layers?.[layerPreview.index]) return restingShot
    const { index, depth } = layerPreview
    const { stops } = restingShot
    const section = restingShot.frame ? flyThroughView.section : null
    const at = section
      ? Math.max(
          0,
          stops.findIndex(({ id }) => id === section),
        )
      : restingShot.t
    return {
      ...restingShot,
      t: Math.min(at + 0.5, stops.length - 1),
      flyThrough: {
        ...restingShot.flyThrough,
        layers: layers.map((layer, i) => (i === index ? { ...layer, depth } : layer)),
      },
    }
  })

  // primitives and the fly-through's own objects: a new shot with the same fly-through, stops, size, mode
  // and kind keeps the mounted layer and its track (a video's preview gives one every frame)
  const frameWidth = $derived(shot.frame?.width ?? width)
  const frameHeight = $derived(shot.frame?.height ?? height)
  const frame = $derived({ width: frameWidth, height: frameHeight })
  const shotMode = $derived(shot.mode)
  const shotLight = $derived(!!shot.light)
  const shotKind = $derived(shot.flyThrough.kind)
  const slides = $derived(slidesOf(shot.flyThrough))
  const shotFlyThrough = $derived(shot.flyThrough)
  const shotStops = $derived(shot.stops)
  const track = $derived(flyThroughTrack(shotFlyThrough, shotStops, frame))
  let still = $state<string | undefined>()
  let host = $state<HTMLElement>()
  let layer: FlyThroughLayer | undefined
  /** a kind with stills on phones, on a phone: the still at the nearest stop, no live layer */
  let phoneStills = $state(false)
  const stills = $derived(shot.mode === 'still' || phoneStills)

  // still mode (and stills on a phone): the cached picture at t (at the nearest stop)
  $effect(() => {
    if (!stills || shot.still) return
    const at = shot.mode === 'still' ? shot : { ...shot, t: Math.round(shot.t) }
    let live = true
    flyThroughStill(at, frame).then(
      (src) => live && (still = src),
      () => {},
    )
    return () => {
      live = false
    }
  })

  // edit and show: the kind's layer, mounted once per kind and frame mode
  $effect(() => {
    const el = host
    const mode = shotMode
    const light = shotLight
    const kindName = shotKind
    const placement = slides
    if (!el || mode === 'still') return
    let live = true
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    void loadFlyThroughStack(kindName, placement).then((kind) => {
      if (!live) return
      phoneStills =
        !!kind.stillsOnPhone &&
        (light || (typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches))
      if (phoneStills) return
      const { width: w, height: h } = untrack(() => frame)
      const t = untrack(() => track)
      const mounted = kind.mount(
        el,
        untrack(() => shot.flyThrough),
        t,
        {
          width: w,
          height: h,
          mode,
          reduced,
          light: !!light,
        },
      )
      layer = mounted
      untrack(() => mounted.draw(shot.t, !!shot.moving))
      // a road in edit mode draws the slides ahead as billboards (3.3)
      const faces = untrack(() => shot.faces)
      if (faces) setFlyThroughFaces(layer, faces)
      onlayer?.(layer, kind, t)
    })
    return () => {
      live = false
      layer?.destroy()
      layer = undefined
      phoneStills = false
    }
  })

  // an edit of the fly-through or its stops, a new size, a new t
  $effect(() => {
    const t = track
    const flyThrough = shotFlyThrough
    layer?.update(flyThrough, t)
  })
  // read before the layer is there, so each effect runs again when its value changes
  $effect(() => {
    const w = frameWidth
    const h = frameHeight
    layer?.resize(w, h)
  })
  $effect(() => {
    const t = shot.t
    const moving = !!shot.moving
    layer?.draw(t, moving)
  })
  // the slides changed: the billboards are asked for anew
  $effect(() => {
    const faces = shot.faces
    if (layer && faces) setFlyThroughFaces(layer, faces)
  })
</script>

<div
  class="fly-through-backdrop"
  data-fly-through={shot.flyThrough.kind}
  data-layer-preview={layerPreview ? '' : undefined}
  aria-hidden="true"
  style:width="{frame.width}px"
  style:height="{frame.height}px"
  bind:this={host}
>
  {#if stills && (shot.still ?? still)}
    <img class="fly-through-still" alt="" src={shot.still ?? still} draggable="false" />
  {/if}
</div>

<style>
  .fly-through-backdrop {
    position: absolute;
    left: 0;
    top: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .fly-through-still {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  :global(.canvas-area:has(.fly-through-backdrop[data-layer-preview]) [data-space-orbit]) {
    visibility: hidden;
  }
</style>
