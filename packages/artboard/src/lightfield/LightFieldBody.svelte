<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { LightFieldElement } from '../types'
  import { mediaIsStill } from '../media/playing.svelte'
  import { embedPlace } from '../embed/preview.svelte'
  import { drawStill, pictureSize, posterKey } from './poster'

  /**
   * A light field outside the video preview (docs/spec/video.md, 14, Picture): its poster
   * while it is fresh, else its still moment drawn here (the drawing loads on use). On the
   * editing canvas a missing or stale poster is drawn again and stored, without an undo step.
   */
  let { el }: { el: LightFieldElement } = $props()

  const editing = !mediaIsStill() && embedPlace() === 'canvas'
  const key = $derived(posterKey(el))
  const fresh = $derived(!!el.poster && el.posterOf === key)
  let canvas = $state<HTMLCanvasElement>()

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
</script>

<div class="artboard-lightfield" style:width="100%" style:height="100%" data-lightfield>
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
