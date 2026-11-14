<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'

  /**
   * The size chooser in a new video's empty scene (docs/spec/video.md, 1, The first
   * screen): the three social shapes of the video presets; the others stay in Resize.
   */
  const SIZES = [
    { ratio: '16:9', name: 'Landscape', width: 1920, height: 1080 },
    { ratio: '9:16', name: 'Portrait', width: 1080, height: 1920 },
    { ratio: '1:1', name: 'Square', width: 1080, height: 1080 },
  ] as const

  const choose = (width: number, height: number) => {
    if (editor.doc.width === width && editor.doc.height === height) return
    editor.resizeDoc(width, height, true)
    editor.fit()
  }
</script>

<div class="video-size-chooser" role="group" aria-label={t('Video size')} data-video-sizes>
  {#each SIZES as size (size.ratio)}
    {@const on = editor.doc.width === size.width && editor.doc.height === size.height}
    <button
      type="button"
      class="size-option"
      class:on
      aria-pressed={on}
      data-video-size={size.ratio}
      onclick={() => choose(size.width, size.height)}
    >
      <!-- the shape itself, 20 px on its long side -->
      <span
        class="shape"
        style:width="{(20 * size.width) / Math.max(size.width, size.height)}px"
        style:height="{(20 * size.height) / Math.max(size.width, size.height)}px"
        aria-hidden="true"
      ></span>
      <span class="ratio">{size.ratio}</span>
      <span class="size-name">{t(size.name)}</span>
    </button>
  {/each}
</div>

<style>
  .video-size-chooser {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
  }

  .size-option {
    display: flex;
    cursor: pointer;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .on {
    border-color: var(--color-brand-500);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .size-option:not(.on):hover {
      border-color: var(--color-ink-300);
      background-color: var(--color-ink-50);
    }
  }

  .shape {
    display: block;
    border-radius: 2px;
    border-style: solid;
    border-width: 1.5px;
    border-color: currentcolor;
  }

  .ratio {
    font-variant-numeric: tabular-nums;
  }

  .size-name {
    font-weight: 400;
  }
</style>
