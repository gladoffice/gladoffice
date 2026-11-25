<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Track } from '../../stage/track'
  import type { Stage } from '../../types-stage'
  import { stageStill, whenShown } from './stills'

  /** One small still of a stage at driver `t`, drawn when it first comes into view. */
  let {
    stage,
    track,
    t,
    width,
    height,
  }: { stage: Stage; track: Track; t: number; width: number; height: number } = $props()

  let src = $state('')
  let shown = $state(false)

  $effect(() => {
    if (!shown) return
    let live = true
    void stageStill(stage, track, t, { width, height }).then((url) => {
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
