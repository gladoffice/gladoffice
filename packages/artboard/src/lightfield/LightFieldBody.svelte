<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { LightField, LightFieldElement } from '../types'
  import { mediaIsStill } from '../media/playing.svelte'
  import { embedPlace } from '../embed/preview.svelte'
  import { drawStill, pictureSize, posterKey } from './poster'
  import { liveLevel, showLightFields } from './live.svelte'

  /**
   * A light field outside the video preview (docs/spec/video.md, 14, Picture): its poster
   * while it is fresh, else its still moment drawn here (the drawing loads on use). On the
   * editing canvas a missing or stale poster is drawn again and stored, without an undo step.
   * In the show, the presenter view and the page preview it plays live over its picture
   * (docs/spec/editors/design-objects.md, Light fields).
   */
  let { el }: { el: LightFieldElement } = $props()

  const editing = !mediaIsStill() && embedPlace() === 'canvas'
  const show = showLightFields()
  const key = $derived(posterKey(el))
  const fresh = $derived(!!el.poster && el.posterOf === key)
  const level = $derived(liveLevel(show, editing))
  let canvas = $state<HTMLCanvasElement>()
  let liveCanvas = $state<HTMLCanvasElement>()
  let picture = $state<HTMLElement>()

  $effect(() => {
    if (fresh || !canvas) return
    void key
    const { width, height } = pictureSize(el, globalThis.devicePixelRatio || 1)
    void drawStill(canvas, el.field, width, height)
  })
  $effect(() => {
    if (!editing || fresh) return
    void key
    const now = el
    void import('./refresh').then(({ refreshIfStale }) => refreshIfStale(now))
  })
  $effect(() => {
    if (!level || !liveCanvas) return
    const target = liveCanvas
    const under = picture
    // a plain copy: drawn every frame, and the document may change under it
    const field = $state.snapshot(el.field) as LightField
    const still = level !== 'full'
    let stop = () => {}
    let gone = false
    // the loop loads with the drawing: nothing of it is in the editor's first open
    void Promise.all([import('./draw'), import('./sample'), import('./play')]).then(([d, s, p]) => {
      if (gone) return
      stop = p.playField(
        target,
        field,
        { draw: d.drawField, sample: (f) => s.sampleField(f) },
        { still, picture: under },
      )
    })
    return () => {
      gone = true
      stop()
    }
  })
</script>

<div
  class="artboard-lightfield"
  style:position="relative"
  style:width="100%"
  style:height="100%"
  data-lightfield
>
  <div bind:this={picture} style:width="100%" style:height="100%">
    {#if fresh}
      <img
        src={el.poster}
        alt={el.name ?? ''}
        draggable="false"
        style:width="100%"
        style:height="100%"
        style:object-fit="fill"
      />
    {:else}
      <canvas bind:this={canvas} style:width="100%" style:height="100%" style:display="block"
      ></canvas>
    {/if}
  </div>
  {#if level}
    <canvas
      bind:this={liveCanvas}
      data-lightfield-live
      aria-hidden="true"
      style:position="absolute"
      style:inset="0"
      style:width="100%"
      style:height="100%"
      style:display="block"
    ></canvas>
  {/if}
</div>
