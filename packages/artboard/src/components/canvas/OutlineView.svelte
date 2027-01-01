<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { outlineOf } from '../../export/print'
  import { ui } from '../uiState.svelte'

  /**
   * Outline view (docs/spec/editors.md, Slides rail and views): every slide's title and
   * text in order; click a slide to edit it.
   */
  const open = (i: number) => {
    editor.setPageIndex(i)
    ui.outline = false
  }
</script>

<div class="artboard-scroll outline-view" data-outline-view>
  <ol class="outline-list">
    {#each editor.doc.pages as page, i (page.id)}
      {@const outline = outlineOf(page)}
      <li>
        <button
          type="button"
          data-outline-slide={i}
          onclick={() => open(i)}
          class="slide {page.hidden ? 'is-hidden' : ''}"
        >
          <span class="number">{i + 1}</span>
          <span class="title">{outline.title || t('Untitled slide')}</span>
          {#each outline.lines as line, l (l)}
            <span class="line">{line}</span>
          {/each}
        </button>
      </li>
    {/each}
  </ol>
</div>

<style>
  .outline-view {
    height: 100%;
    overflow-y: auto;
    background-color: var(--color-surface);
    padding-inline: 2rem;
    padding-block: 1.5rem;
  }

  .outline-list {
    margin-inline: auto;
    display: flex;
    max-width: 48rem;
    flex-direction: column;
    gap: 1rem;
  }

  .slide {
    display: block;
    width: 100%;
    border-radius: 0.5rem;
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    text-align: start;
  }

  @media (hover: hover) {
    .slide:hover {
      background-color: var(--color-ink-50);
    }
  }

  .is-hidden {
    opacity: 50%;
  }

  .number {
    margin-inline-end: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }

  .title {
    font-weight: 600;
    color: var(--color-ink-900);
  }

  .line {
    margin-inline-start: 1.5rem;
    display: block;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-700);
  }
</style>
