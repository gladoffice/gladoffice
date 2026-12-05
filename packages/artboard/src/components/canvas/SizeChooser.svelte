<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { NEW_SIZES } from '../../data/presets'
  import { isVideo } from '../../video/model'
  import { ui } from '../uiState.svelte'

  /**
   * The size chooser on a new design's or video's empty first page
   * (docs/spec/editors/presentation.md, New-document sizes; docs/spec/video.md, 1): three
   * quick sizes and More, which opens Resize with the rest.
   */
  const video = $derived(isVideo(editor.doc))
  const sizes = $derived(video ? NEW_SIZES.video : NEW_SIZES.design)

  /** a ratio shows as it is, a name ("A4") in the interface language */
  const shown = (label: string) => (/[A-Za-z]/.test(label) ? t(label) : label)

  const choose = (width: number, height: number) => {
    if (editor.doc.width === width && editor.doc.height === height) return
    editor.resizeDoc(width, height, true)
    editor.refit() // whole, as a design or a video comes up, on undo and redo too
  }
</script>

<div
  class="new-size-chooser"
  role="group"
  aria-label={video ? t('Video size') : t('Design size')}
  data-new-sizes
>
  {#each sizes as size (size.id)}
    {@const on = editor.doc.width === size.width && editor.doc.height === size.height}
    <button
      type="button"
      class="size-option"
      class:on
      aria-pressed={on}
      data-size={size.id}
      onclick={() => choose(size.width, size.height)}
    >
      <!-- the shape itself, 20 px on its long side -->
      <span
        class="shape"
        style:width="{(20 * size.width) / Math.max(size.width, size.height)}px"
        style:height="{(20 * size.height) / Math.max(size.width, size.height)}px"
        aria-hidden="true"
      ></span>
      <span class="ratio">{shown(size.label)}</span>
      <span class="size-name">{t(size.shape)}</span>
    </button>
  {/each}
  <button
    type="button"
    class="size-option more"
    data-new-size-more
    onclick={() => (ui.dialog = 'resize')}
  >
    <span class="ratio">{t('More')}</span>
  </button>
</div>

<style>
  .new-size-chooser {
    display: flex;
    align-items: stretch;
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

  .more {
    justify-content: center;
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
