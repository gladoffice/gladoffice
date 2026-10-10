<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { EyeOff } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import Icon from '../ui/Icon.svelte'
  import { ui } from '../uiState.svelte'
  import PageThumbnail from './PageThumbnail.svelte'

  /**
   * Slide Sorter (docs/spec/editors.md, Views): every slide in a grid; drag one to move it,
   * double-click (or Enter) to edit it. Hidden slides are marked.
   */
  const doc = $derived(editor.doc)
  let dragFrom = $state<number | null>(null)
  let dragOver = $state<number | null>(null)
  const open = (i: number) => {
    editor.setPageIndex(i)
    ui.sorter = false
  }
</script>

<div class="h-full overflow-y-auto bg-ink-50 p-6" data-slide-sorter>
  <div class="grid gap-6" style:grid-template-columns="repeat(auto-fill, minmax(220px, 1fr))">
    {#each doc.pages as page, i (page.id)}
      <div class="flex flex-col items-center gap-1.5">
        <div
          role="button"
          tabindex="0"
          data-sorter-slide={i}
          data-hidden-slide={page.hidden || undefined}
          draggable="true"
          aria-label={t('Page {n}', { n: i + 1 })}
          ondragstart={(e) => {
            dragFrom = i
            e.dataTransfer?.setData('text/plain', String(i))
          }}
          ondragend={() => {
            dragFrom = null
            dragOver = null
          }}
          ondragover={(e) => {
            if (dragFrom === null) return
            e.preventDefault()
            dragOver = i
          }}
          ondrop={(e) => {
            e.preventDefault()
            if (dragFrom !== null && dragFrom !== i) editor.movePage(dragFrom, i)
            dragFrom = null
            dragOver = null
          }}
          onclick={() => editor.setPageIndex(i)}
          ondblclick={() => open(i)}
          onkeydown={(e) => {
            if (e.key === 'Enter') open(i)
          }}
          class="relative cursor-pointer rounded-md bg-surface transition-shadow {i ===
          editor.pageIndex
            ? 'ring-2 ring-brand-500'
            : 'ring-1 ring-ink-200 hover:ring-ink-300'} {dragOver === i && dragFrom !== i
            ? 'ring-2 ring-brand-300'
            : ''} {page.hidden ? 'opacity-50' : ''}"
        >
          <PageThumbnail
            {page}
            width={doc.width}
            height={Math.min(pageHeight(doc, page), doc.height)}
            targetWidth={220}
            number={i + 1}
          />
        </div>
        <div class="flex items-center gap-1 text-xs tabular-nums text-ink-500">
          {#if page.hidden}<Icon icon={EyeOff} size={12} />{/if}
          {i + 1}
        </div>
      </div>
    {/each}
  </div>
</div>
