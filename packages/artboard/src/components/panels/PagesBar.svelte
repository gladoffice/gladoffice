<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Copy, Plus, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import { deletePageWithUndo } from '../actions'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import Icon from '../ui/Icon.svelte'

  /** Bottom strip of page thumbnails: switch, duplicate, delete, reorder, add. */
  let dragFrom = $state<number | null>(null)
  let dragOver = $state<number | null>(null)

  const doc = $derived(editor.doc)
  const targetWidth = $derived(
    doc.width >= doc.height ? 96 : Math.round((96 * doc.width * 1.2) / doc.height),
  )

  const endDrag = () => {
    dragFrom = null
    dragOver = null
  }

  const PAGE_BTN =
    'flex h-5 w-5 items-center justify-center rounded bg-surface/90 text-ink-600 shadow-sm'
</script>

<div
  class="oab-scroll flex shrink-0 items-end gap-2 overflow-x-auto border-t border-ink-100 bg-surface px-3 py-2"
>
  {#each doc.pages as page, i (page.id)}
    {@const active = i === editor.pageIndex}
    <div class="flex shrink-0 flex-col">
      <div
        role="button"
        tabindex="0"
        title={t('Page {n}', { n: i + 1 })}
        draggable="true"
        ondragstart={(e) => {
          dragFrom = i
          e.dataTransfer?.setData('text/plain', String(i))
          if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
        }}
        ondragend={endDrag}
        ondragover={(e) => {
          if (dragFrom === null) return
          e.preventDefault()
          dragOver = i
        }}
        ondragleave={() => {
          if (dragOver === i) dragOver = null
        }}
        ondrop={(e) => {
          e.preventDefault()
          if (dragFrom !== null && dragFrom !== i) editor.movePage(dragFrom, i)
          endDrag()
        }}
        onclick={() => editor.setPageIndex(i)}
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') editor.setPageIndex(i)
        }}
        class="group relative cursor-pointer rounded-md bg-surface transition-shadow {active
          ? 'ring-2 ring-brand-500'
          : 'ring-1 ring-ink-200 hover:ring-ink-300'} {dragOver === i && dragFrom !== i
          ? 'ring-2 ring-brand-300'
          : ''}"
      >
        <div class="flex h-16 items-center overflow-hidden rounded-md">
          <!-- a long web page shows its first screen -->
          <PageThumbnail
            {page}
            width={doc.width}
            height={Math.min(pageHeight(doc, page), doc.height)}
            {targetWidth}
          />
        </div>
        <div
          class="absolute right-1 top-1 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100"
        >
          <button
            type="button"
            title={t('Duplicate page')}
            aria-label={t('Duplicate page')}
            onclick={(e) => {
              e.stopPropagation()
              editor.duplicatePage(i)
            }}
            class="{PAGE_BTN} hover:text-brand-600"
          >
            <Icon icon={Copy} size={11} />
          </button>
          {#if doc.pages.length > 1}
            <button
              type="button"
              title={t('Delete page')}
              aria-label={t('Delete page')}
              onclick={(e) => {
                e.stopPropagation()
                deletePageWithUndo(i)
              }}
              class="{PAGE_BTN} hover:text-red-600"
            >
              <Icon icon={Trash2} size={11} />
            </button>
          {/if}
        </div>
      </div>
      <div
        class="mt-1 text-center text-[10px] {active
          ? 'font-semibold text-brand-600'
          : 'text-ink-400'}"
      >
        {i + 1}
      </div>
    </div>
  {/each}

  <div class="flex shrink-0 flex-col">
    <button
      type="button"
      title={t('Add page')}
      aria-label={t('Add page')}
      onclick={() => editor.addPage()}
      class="flex h-16 w-16 items-center justify-center rounded-lg border-2 border-dashed border-ink-200 text-ink-400 transition-colors hover:border-brand-400 hover:text-brand-600"
    >
      <Icon icon={Plus} size={16} />
    </button>
    <div class="mt-1 text-center text-[10px] text-transparent select-none">+</div>
  </div>
</div>
