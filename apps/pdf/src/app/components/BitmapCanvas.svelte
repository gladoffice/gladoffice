<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { RenderedBitmap } from '@/engine/pdfium/render';
  let {
    bitmap,
    label,
    className = '',
  }: { bitmap?: RenderedBitmap; label: string; className?: string } = $props();
  let canvas = $state<HTMLCanvasElement>();
  $effect(() => {
    if (!canvas || !bitmap) return;
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas
      .getContext('2d')
      ?.putImageData(new ImageData(bitmap.data, bitmap.width, bitmap.height), 0, 0);
  });
</script>

{#if bitmap}
  <canvas bind:this={canvas} aria-label={label} class={['canvas', className]}></canvas>
{:else}
  <div class="placeholder">{label}</div>
{/if}

<style>
  .canvas {
    display: block;
    height: auto;
    max-width: 100%;
  }

  .placeholder {
    padding: 0.75rem;
    font-size: 12px;
    color: var(--text-muted);
  }
</style>
