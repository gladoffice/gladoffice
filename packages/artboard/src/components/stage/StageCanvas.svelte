<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { stageView } from './state.svelte'
  import StagePreview from './StagePreview.svelte'

  /**
   * Stage mode over the canvas (docs/spec/slides-stage.md, 4.1): the slide's elements are
   * dimmed to 40 % and locked (this surface takes the pointer; the wheel still pans and
   * zooms), and Preview transition plays here in place of the editing view. A kind's own
   * editing on the canvas (a strip's items, 4.3) goes inside `[data-stage-canvas]`.
   */

  let surface = $state<HTMLElement>()

  /** the wheel goes on to the canvas below, which pans and zooms */
  function wheel(e: WheelEvent) {
    const viewport = surface?.parentElement?.querySelector('.artboard-viewport')
    if (!viewport) return
    e.preventDefault()
    viewport.dispatchEvent(new WheelEvent('wheel', e))
  }
</script>

<div bind:this={surface} class="stage-canvas" data-stage-canvas role="presentation" onwheel={wheel}>
  {#if stageView.previewing}
    {#key stageView.previewing}<StagePreview controller={stageView.previewing} />{/key}
  {/if}
</div>

<style>
  .stage-canvas {
    position: absolute;
    inset: 0;
    z-index: 1;
  }

  /* the slide's own elements, dimmed while the stage is edited */
  :global(
    .canvas-area:has(> [data-stage-canvas]) .artboard-page-shell [data-artboard-page] > [data-el-id]
  ) {
    opacity: 0.4;
  }
</style>
