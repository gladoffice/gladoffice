<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Track } from '../../fly-through/track'
  import type { FlyThrough } from '../../types-fly-through'
  import { flyThroughStill, whenShown } from './stills'

  /** One small still of a fly-through at driver `t`, drawn when it first comes into view. */
  let {
    flyThrough,
    track,
    t,
    width,
    height,
  }: { flyThrough: FlyThrough; track: Track; t: number; width: number; height: number } = $props()

  let src = $state('')
  let shown = $state(false)

  $effect(() => {
    if (!shown) return
    let live = true
    void flyThroughStill(flyThrough, track, t, { width, height }).then((url) => {
      if (live) src = url
    })
    return () => {
      live = false
    }
  })
</script>

<span class="still" {@attach (node) => whenShown(node, () => (shown = true))}>
  {#if src}<img {src} alt="" draggable="false" />{/if}
</span>

<style>
  .still {
    display: block;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background-color: var(--color-ink-100);
  }

  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: left center;
  }
</style>
