<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { htmlDir, htmlLang, type Lang } from '@gladoffice/i18n';
  import { signatureInkPixels } from '@/app/editor/image-tools-pixels';
  import type { ImagePixels } from '@/engine/text/util/imagePixels';

  let {
    source,
    cleaned,
    onCleanedChange,
    labels,
    lang,
  }: {
    source: ImagePixels;
    cleaned: boolean;
    onCleanedChange: (value: boolean) => void;
    labels: { blackAndWhite: string; preview: string };
    lang: Lang;
  } = $props();
  let canvas = $state<HTMLCanvasElement>();
  const pixels = $derived(cleaned ? signatureInkPixels(source) : source);
  $effect(() => {
    const image = pixels;
    if (!canvas) return;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas
      .getContext('2d')
      ?.putImageData(
        new ImageData(new Uint8ClampedArray(image.rgba), image.width, image.height),
        0,
        0,
      );
  });
</script>

<div lang={htmlLang(lang)} dir={htmlDir(lang)}>
  <label
    ><input
      type="checkbox"
      checked={cleaned}
      onchange={(event) => onCleanedChange(event.currentTarget.checked)}
    />{labels.blackAndWhite}</label
  >
  <canvas bind:this={canvas} aria-label={labels.preview}></canvas>
</div>

<style>
  div {
    width: 100%;
    color: var(--text);
  }
  label {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 8px;
    font: var(--text-sm) var(--font-ui);
  }
  input {
    accent-color: var(--color-border-brand);
  }
  canvas {
    display: block;
    max-width: 100%;
    max-height: 120px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: repeating-conic-gradient(var(--surface-subtle) 0% 25%, var(--canvas) 0% 50%) 0 0 /
      16px 16px;
  }
</style>
