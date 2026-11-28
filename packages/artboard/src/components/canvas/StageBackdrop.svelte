<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { StageShot } from '../../stage/shot'
  import { PHONE_QUERY, type StageKindModule, type StageLayer } from '../../stage/kind'
  import type { Track } from '../../stage/track'
  import { loadStageKindWithArt as loadStageKind } from '../../stage/load-art'
  import { stageStill } from '../../stage/still'
  import { stageTrack } from '../../stage/track'
  import { setStageFaces } from '../../stage/faces'
  import { stageView } from '../stage/state.svelte'

  /**
   * The continuous stage behind a page's elements (docs/spec/slides-stage.md, 2.3): the kind's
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
    shot: StageShot
    width: number
    height: number
    /** the live layer once mounted (Present drives its moves) */
    onlayer?: (layer: StageLayer, kind: StageKindModule, track: Track) => void
  } = $props()

  const layerPreview = $derived(restingShot.mode === 'edit' ? stageView.layerPreview : null)
  const shot = $derived.by((): StageShot => {
    const layers = restingShot.stage.layers
    if (!layerPreview || !layers?.[layerPreview.index]) return restingShot
    const { index, depth } = layerPreview
    const { stops } = restingShot
    const section = restingShot.frame ? stageView.section : null
    const at = section
      ? Math.max(
          0,
          stops.findIndex(({ id }) => id === section),
        )
      : restingShot.t
    return {
      ...restingShot,
      t: Math.min(at + 0.5, stops.length - 1),
      stage: {
        ...restingShot.stage,
        layers: layers.map((layer, i) => (i === index ? { ...layer, depth } : layer)),
      },
    }
  })

  // primitives and the stage's own objects: a new shot with the same stage, stops, size, mode
  // and kind keeps the mounted layer and its track (a video's preview gives one every frame)
  const frameWidth = $derived(shot.frame?.width ?? width)
  const frameHeight = $derived(shot.frame?.height ?? height)
  const frame = $derived({ width: frameWidth, height: frameHeight })
  const shotMode = $derived(shot.mode)
  const shotLight = $derived(!!shot.light)
  const shotKind = $derived(shot.stage.kind)
  const shotStage = $derived(shot.stage)
  const shotStops = $derived(shot.stops)
  const track = $derived(stageTrack(shotStage, shotStops, frame))
  let still = $state<string | undefined>()
  let host = $state<HTMLElement>()
  let layer: StageLayer | undefined
  /** a kind with stills on phones, on a phone: the still at the nearest stop, no live layer */
  let phoneStills = $state(false)
  const stills = $derived(shot.mode === 'still' || phoneStills)

  // still mode (and stills on a phone): the cached picture at t (at the nearest stop)
  $effect(() => {
    if (!stills || shot.still) return
    const at = shot.mode === 'still' ? shot : { ...shot, t: Math.round(shot.t) }
    let live = true
    stageStill(at, frame).then(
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
    if (!el || mode === 'still') return
    let live = true
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    void loadStageKind(kindName).then((kind) => {
      if (!live) return
      phoneStills =
        !!kind.stillsOnPhone &&
        (light || (typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches))
      if (phoneStills) return
      const { width: w, height: h } = untrack(() => frame)
      const t = untrack(() => track)
      layer = kind.mount(
        el,
        untrack(() => shot.stage),
        t,
        {
          width: w,
          height: h,
          mode,
          reduced,
          light: !!light,
        },
      )
      layer.draw(untrack(() => shot.t))
      // a road in edit mode draws the slides ahead as billboards (3.3)
      const faces = untrack(() => shot.faces)
      if (faces) setStageFaces(layer, faces)
      onlayer?.(layer, kind, t)
    })
    return () => {
      live = false
      layer?.destroy()
      layer = undefined
      phoneStills = false
    }
  })

  // an edit of the stage or its stops, a new size, a new t
  $effect(() => {
    const t = track
    const stage = shotStage
    layer?.update(stage, t)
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
    if (layer && faces) setStageFaces(layer, faces)
  })
</script>

<div
  class="stage-backdrop"
  data-stage={shot.stage.kind}
  data-layer-preview={layerPreview ? '' : undefined}
  aria-hidden="true"
  style:width="{frame.width}px"
  style:height="{frame.height}px"
  bind:this={host}
>
  {#if stills && (shot.still ?? still)}
    <img class="stage-still" alt="" src={shot.still ?? still} draggable="false" />
  {/if}
</div>

<style>
  .stage-backdrop {
    position: absolute;
    left: 0;
    top: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .stage-still {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  :global(.canvas-area:has(.stage-backdrop[data-layer-preview]) [data-space-orbit]) {
    visibility: hidden;
  }
</style>
