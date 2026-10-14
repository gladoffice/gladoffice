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

<div class="artboard-scroll h-full overflow-y-auto bg-surface px-8 py-6" data-outline-view>
  <ol class="mx-auto flex max-w-3xl flex-col gap-4">
    {#each editor.doc.pages as page, i (page.id)}
      {@const outline = outlineOf(page)}
      <li>
        <button
          type="button"
          data-outline-slide={i}
          onclick={() => open(i)}
          class="block w-full rounded-lg px-3 py-2 text-left hover:bg-ink-50 {page.hidden
            ? 'opacity-50'
            : ''}"
        >
          <span class="me-2 text-xs tabular-nums text-ink-400">{i + 1}</span>
          <span class="font-semibold text-ink-900">{outline.title || t('Untitled slide')}</span>
          {#each outline.lines as line, l (l)}
            <span class="ms-6 block text-sm text-ink-700">{line}</span>
          {/each}
        </button>
      </li>
    {/each}
  </ol>
</div>
