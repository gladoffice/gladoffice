<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { EyeOff } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import PageThumbnail from './PageThumbnail.svelte'
  import { pageShot } from '../../fly-through/shot'
  import { dropLineStyle, PageDrag } from '../panels/pageDrag.svelte'

  /**
   * Slide Sorter (docs/spec/editors.md, Views): every slide in a grid; drag one to move it,
   * double-click (or Enter) to edit it, a click or Space chooses it. Hidden slides are marked.
   */
  const doc = $derived(editor.doc)
  const drag = new PageDrag(() => 'x')
  const choose = (i: number, e: MouseEvent | KeyboardEvent) =>
    editor.choosePage(i, e.shiftKey ? 'extend' : e.ctrlKey || e.metaKey ? 'toggle' : 'only')
  const open = (i: number) => {
    editor.setPageIndex(i)
    ui.sorter = false
  }
  /** a slide's width here, px: about as many portrait slides fit as wide ones */
  const cell = $derived(doc.height > doc.width ? 120 : 220)
</script>

<div class="slide-sorter" data-slide-sorter>
  <div
    role="group"
    aria-label={t('Slides')}
    class="sorter-grid"
    style:grid-template-columns="repeat(auto-fill, minmax({cell}px, 1fr))"
    ondragover={(e) => drag.over(e, e.currentTarget)}
    ondragleave={(e) => drag.leave(e, e.currentTarget)}
    ondrop={(e) => drag.finish(e)}
  >
    {#each doc.pages as page, i (page.id)}
      {@const chosen = i !== editor.pageIndex && editor.pageRange.includes(page.id)}
      <div class="item">
        <div
          role="button"
          tabindex="0"
          data-sorter-slide={i}
          data-page-index={i}
          data-chosen={chosen || i === editor.pageIndex || undefined}
          aria-current={i === editor.pageIndex}
          aria-pressed={chosen || i === editor.pageIndex}
          data-hidden-slide={page.hidden || undefined}
          draggable="true"
          aria-label={t('Page {n}', { n: i + 1 })}
          ondragstart={(e) => drag.start(e, i)}
          ondragend={() => drag.end()}
          onclick={(e) => choose(i, e)}
          ondblclick={() => open(i)}
          onkeydown={(e) => {
            if (e.key === 'Enter') open(i)
            else if (e.key === ' ') {
              e.preventDefault()
              choose(i, e)
            }
          }}
          class="thumb {i === editor.pageIndex
            ? 'current'
            : chosen
              ? 'chosen'
              : 'plain'} {page.hidden ? 'is-hidden' : ''}"
        >
          {#if drag.drop?.index === i}
            <!-- where the dragged slides will land -->
            <div
              data-page-drop
              aria-hidden="true"
              class="drop"
              style={dropLineStyle(drag.drop, 'x', 24)}
            ></div>
          {/if}
          <PageThumbnail
            {page}
            width={doc.width}
            height={Math.min(pageHeight(doc, page), doc.height)}
            targetWidth={cell}
            number={i + 1}
            flyThrough={pageShot(doc, page, 'still', true)}
          />
        </div>
        <div class="number">
          {#if page.hidden}<Icon icon={EyeOff} size={12} />{/if}
          {i + 1}
        </div>
      </div>
    {/each}
  </div>
</div>

<style>
  .slide-sorter {
    height: 100%;
    overflow-y: auto;
    background-color: var(--color-ink-50);
    padding: 1.5rem;
  }

  .sorter-grid {
    display: grid;
    gap: 1.5rem;
  }

  .item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.375rem;
  }

  .thumb {
    position: relative;
    cursor: pointer;
    border-radius: 0.375rem;
    background-color: var(--color-surface);
    transition-property: box-shadow;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .current {
    box-shadow: 0 0 0 2px var(--color-brand-500);
  }

  .chosen {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .plain {
    box-shadow: 0 0 0 1px var(--color-ink-200);
  }

  @media (hover: hover) {
    .plain:hover {
      box-shadow: 0 0 0 1px var(--color-ink-300);
    }
  }

  .is-hidden {
    opacity: 50%;
  }

  .drop {
    pointer-events: none;
    position: absolute;
    z-index: 10;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-brand-500);
  }

  .number {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
    font-variant-numeric: tabular-nums;
  }
</style>
