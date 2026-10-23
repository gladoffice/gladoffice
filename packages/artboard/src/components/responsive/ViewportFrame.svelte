<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The preview's viewport (editors.md, Auto layout and breakpoints): what a screen of this
   * size shows before scrolling; the page below it is dimmed. Chrome, drawn over the page.
   */
  import { editor } from '../../store/editorStore.svelte'
  import { preview } from './preview.svelte'

  let { width, pageHeight }: { width: number; pageHeight: number } = $props()
  const h = $derived(preview.height ?? 0)
</script>

<div
  class="artboard-viewport-frame"
  data-viewport-frame
  aria-hidden="true"
  style:width="{width}px"
  style:height="{h}px"
  style:border-width="{2 / editor.zoom}px"
></div>
{#if pageHeight > h}
  <div
    class="artboard-viewport-below"
    aria-hidden="true"
    style:top="{h}px"
    style:width="{width}px"
    style:height="{pageHeight - h}px"
  ></div>
{/if}

<style>
  .artboard-viewport-frame {
    position: absolute;
    left: 0;
    top: 0;
    border-style: solid;
    border-color: var(--color-brand-500);
    pointer-events: none;
    box-sizing: content-box;
    margin: -1px;
  }
  .artboard-viewport-below {
    position: absolute;
    left: 0;
    background: color-mix(in srgb, var(--ab-canvas) 55%, transparent);
    pointer-events: none;
  }
</style>
