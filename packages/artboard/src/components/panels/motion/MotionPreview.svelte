<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte'
  import { artboardPlayer, type Player } from '../../../animation/player'
  import { livePieces } from '../../../animation/pieces'
  import { motionLevel, reduceTimeline } from '../../../animation/reduce'
  import type { Page } from '../../../types'
  import PageThumbnail from '../../canvas/PageThumbnail.svelte'
  import { SAMPLE, sampleTimeline } from './samples'

  /**
   * The picker's live preview (docs/spec/editors.md, Animate panel): a sample page played
   * by the motion engine, again 600 ms after each run ends (loops run 3 s), until the
   * sample changes or the preview goes.
   */
  let { page, width = 160 }: { page: Page | null; width?: number } = $props()

  let root = $state<HTMLElement>()

  $effect(() => {
    const sample = page
    if (!sample || !root) return
    let alive = true
    let player: Player | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeline = reduceTimeline(sampleTimeline(sample), motionLevel())
    const looping = !!timeline.loops?.length || !!timeline.camera?.length
    const run = async () => {
      await tick()
      if (!alive || !root) return
      player?.cancel()
      player = artboardPlayer(root, timeline, livePieces)
      player.reset()
      await player.playAuto()
      if (!alive) return
      timer = setTimeout(run, looping ? 3000 : 600)
    }
    void run()
    return () => {
      alive = false
      clearTimeout(timer)
      player?.cancel()
    }
  })
</script>

<div
  bind:this={root}
  data-motion-preview
  class="motion-preview"
  style:width="{width}px"
  style:height="{(width * SAMPLE.height) / SAMPLE.width}px"
>
  {#if page}
    {#key page}
      <PageThumbnail {page} width={SAMPLE.width} height={SAMPLE.height} targetWidth={width} />
    {/key}
  {/if}
</div>

<style>
  .motion-preview {
    pointer-events: none;
    overflow: hidden;
    border-radius: 0.375rem;
    background-color: var(--color-ink-50);
    color: var(--color-brand-600);
  }
</style>
