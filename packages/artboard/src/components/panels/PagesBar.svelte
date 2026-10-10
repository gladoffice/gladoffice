<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { ChevronDown, Copy, Eye, EyeOff, Plus, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import { deletePageWithUndo, insertElements } from '../actions'
  import { showContextMenu } from '../overlays.svelte'
  import { copiedSlides } from '../../store/slideClipboard'
  import { createImage } from '../../utils/factory'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import Icon from '../ui/Icon.svelte'
  import Popover from '../ui/Popover.svelte'
  import LayoutGrid from '../pickers/LayoutGrid.svelte'
  import { layoutsOf, nextLayout } from '../../layouts/layouts'

  /**
   * Page thumbnails: switch, duplicate, delete, reorder, add. A strip under the canvas
   * for designs; for decks (`vertical`), PowerPoint's slide rail beside it.
   */
  let { vertical = false }: { vertical?: boolean } = $props()

  let dragFrom = $state<number | null>(null)
  let dragOver = $state<number | null>(null)

  const doc = $derived(editor.doc)
  const targetWidth = $derived(
    vertical ? 148 : doc.width >= doc.height ? 96 : Math.round((96 * doc.width * 1.2) / doc.height),
  )
  const label = (key: 'item' | 'duplicate' | 'delete' | 'add', n = 0) =>
    vertical
      ? {
          item: t('Slide {n}', { n }),
          duplicate: t('Duplicate slide'),
          delete: t('Delete slide'),
          add: t('New slide'),
        }[key]
      : {
          item: t('Page {n}', { n }),
          duplicate: t('Duplicate page'),
          delete: t('Delete page'),
          add: t('Add page'),
        }[key]

  /** paste the copied slide's look as a picture on the current slide */
  async function pasteAsPicture() {
    const slides = copiedSlides()
    const page = slides?.pages[0]
    if (!slides || !page) return
    const { rasterizePageToDataUrl } = await import('../../export/rasterize')
    const src = await rasterizePageToDataUrl(page, slides.width, slides.height, { scale: 1 })
    const width = Math.round(editor.doc.width * 0.5)
    insertElements([
      createImage({
        src,
        width,
        height: Math.round((width * slides.height) / slides.width),
        naturalAspect: slides.width / slides.height,
      }),
    ])
  }

  /** the slide rail's menu, PowerPoint's: cut, copy, paste, duplicate, hide, delete */
  function slideMenu(x: number, y: number, i: number) {
    const page = editor.doc.pages[i]
    const single = editor.doc.pages.length <= 1
    showContextMenu(x, y, [
      {
        label: t('Cut'),
        disabled: single,
        onClick: () => {
          editor.copyPage(i)
          deletePageWithUndo(i)
        },
      },
      { label: t('Copy'), onClick: () => editor.copyPage(i) },
      { label: t('Paste'), disabled: !copiedSlides(), onClick: () => editor.pastePages(i) },
      {
        label: t('Paste as picture'),
        disabled: !copiedSlides(),
        onClick: () => void pasteAsPicture(),
      },
      'divider',
      { label: label('duplicate'), onClick: () => editor.duplicatePage(i) },
      ...(doc.pages[i]?.layout
        ? [{ label: t('Reset slide'), onClick: () => void editor.resetSlide(i) }]
        : []),
      {
        label: page?.hidden ? t('Show slide') : t('Hide slide'),
        onClick: () => editor.setPageHidden(i, !page?.hidden),
      },
      'divider',
      {
        label: label('delete'),
        danger: true,
        disabled: single,
        onClick: () => deletePageWithUndo(i),
      },
    ])
  }

  // the rail moves with ↑/↓ and keeps the current slide in view; Ctrl+C, X and V copy,
  // cut and paste slides there
  let rail = $state<HTMLDivElement>()
  const railKey = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey
    const key = e.key.toLowerCase()
    if (mod && !e.altKey && (key === 'c' || key === 'x' || key === 'v')) {
      // the master and its layouts are not copied, cut or pasted
      if (editor.masterView) return
      if ((e.target as HTMLElement).closest('input, textarea')) return
      e.preventDefault()
      e.stopPropagation()
      if (key === 'v') editor.pastePages()
      else {
        editor.copyPage()
        if (key === 'x') deletePageWithUndo(editor.pageIndex)
      }
      return
    }
    // PowerPoint's rail keys: up and down, Page Up and Page Down, Home and End
    const to: Record<string, number> = {
      ArrowUp: editor.pageIndex - 1,
      PageUp: editor.pageIndex - 1,
      ArrowDown: editor.pageIndex + 1,
      PageDown: editor.pageIndex + 1,
      Home: 0,
      End: doc.pages.length - 1,
    }
    if (!vertical || !(e.key in to)) return
    if ((e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    editor.setPageIndex(Math.max(0, Math.min(doc.pages.length - 1, to[e.key]!)))
  }
  $effect(() => {
    if (!vertical || !rail) return
    const thumbs = rail.querySelectorAll('[data-page-thumb]')
    thumbs[editor.pageIndex]?.scrollIntoView({ block: 'nearest' })
  })

  const endDrag = () => {
    dragFrom = null
    dragOver = null
  }

  const PAGE_BTN =
    'flex h-5 w-5 items-center justify-center rounded bg-surface/90 text-ink-600 shadow-sm'
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  bind:this={rail}
  data-page-strip={vertical ? undefined : ''}
  data-slide-rail={vertical ? '' : undefined}
  role={vertical ? 'navigation' : undefined}
  aria-label={vertical ? t('Slides') : undefined}
  tabindex={vertical ? 0 : undefined}
  onkeydown={railKey}
  class="oab-scroll flex shrink-0 bg-surface {vertical
    ? 'w-[196px] flex-col gap-3 overflow-y-auto border-e border-ink-100 p-3 outline-none'
    : 'items-end gap-2 overflow-x-auto border-t border-ink-100 px-3 py-2'}"
>
  {#each doc.pages as page, i (page.id)}
    {@const active = i === editor.pageIndex}
    <div class="flex shrink-0 {vertical ? 'flex-row items-start gap-1.5' : 'flex-col'}">
      {#if vertical}
        <div
          class="w-4 pt-0.5 text-end text-[11px] tabular-nums {active
            ? 'font-semibold text-brand-600'
            : 'text-ink-400'} {page.hidden ? 'line-through' : ''}"
        >
          {i + 1}
        </div>
      {/if}
      <div
        role="button"
        tabindex="0"
        data-page-thumb
        data-hidden-slide={page.hidden || undefined}
        title={editor.masterView
          ? page.name
          : page.hidden
            ? `${label('item', i + 1)} · ${t('Hidden slide')}`
            : label('item', i + 1)}
        draggable={!editor.masterView}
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
        oncontextmenu={(e) => {
          e.preventDefault()
          editor.setPageIndex(i)
          if (!editor.masterView) slideMenu(e.clientX, e.clientY, i)
        }}
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') editor.setPageIndex(i)
        }}
        class="group relative cursor-pointer rounded-md bg-surface transition-shadow {active
          ? 'ring-2 ring-brand-500'
          : 'ring-1 ring-ink-200 hover:ring-ink-300'} {dragOver === i && dragFrom !== i
          ? 'ring-2 ring-brand-300'
          : ''}"
      >
        <div
          class="flex {vertical ? '' : 'h-16'} items-center overflow-hidden rounded-md {page.hidden
            ? 'opacity-40'
            : ''}"
        >
          <!-- a long web page shows its first screen -->
          <PageThumbnail
            {page}
            width={doc.width}
            height={Math.min(pageHeight(doc, page), doc.height)}
            {targetWidth}
            number={i + 1}
          />
        </div>
        <div
          class="absolute right-1 top-1 flex gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 {editor.masterView
            ? 'hidden'
            : ''}"
        >
          <button
            type="button"
            title={label('duplicate')}
            aria-label={label('duplicate')}
            onclick={(e) => {
              e.stopPropagation()
              editor.duplicatePage(i)
            }}
            class="{PAGE_BTN} hover:text-brand-600"
          >
            <Icon icon={Copy} size={11} />
          </button>
          {#if vertical}
            <button
              type="button"
              data-hide-slide
              title={page.hidden ? t('Show slide') : t('Hide slide')}
              aria-label={page.hidden ? t('Show slide') : t('Hide slide')}
              aria-pressed={!!page.hidden}
              onclick={(e) => {
                e.stopPropagation()
                editor.setPageHidden(i, !page.hidden)
              }}
              class="{PAGE_BTN} hover:text-brand-600"
            >
              <Icon icon={page.hidden ? Eye : EyeOff} size={11} />
            </button>
          {/if}
          {#if doc.pages.length > 1}
            <button
              type="button"
              title={label('delete')}
              aria-label={label('delete')}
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
      {#if !vertical}
        <div
          class="mt-1 text-center text-[10px] {active
            ? 'font-semibold text-brand-600'
            : 'text-ink-400'}"
        >
          {i + 1}
        </div>
      {/if}
    </div>
  {/each}

  {#if editor.masterView}
    <!-- the master and its layouts: no slides to add here -->
  {:else if vertical}
    <!-- a new slide takes the current slide's layout (Title and Content after a title);
         the menu picks another, as PowerPoint's New Slide gallery -->
    <div class="ms-[22px] flex shrink-0 gap-1">
      <button
        type="button"
        data-add-slide
        onclick={() =>
          editor.addPage(editor.pageIndex, nextLayout(layoutsOf(editor.doc), editor.page.layout))}
        class="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-ink-200 text-xs font-semibold text-ink-500 transition-colors hover:border-brand-400 hover:text-brand-600"
      >
        <Icon icon={Plus} size={14} />
        {label('add')}
      </button>
      <Popover width={300} align="start">
        {#snippet trigger(open)}
          <button
            type="button"
            data-add-slide-layout
            aria-label={t('New slide with layout')}
            title={t('New slide with layout')}
            class="flex h-9 w-8 items-center justify-center rounded-lg border-2 border-dashed transition-colors hover:border-brand-400 hover:text-brand-600 {open
              ? 'border-brand-400 text-brand-600'
              : 'border-ink-200 text-ink-500'}"
          >
            <Icon icon={ChevronDown} size={14} />
          </button>
        {/snippet}
        {#snippet children(close)}
          <LayoutGrid
            layouts={layoutsOf(editor.doc)}
            width={editor.doc.width}
            height={editor.doc.height}
            onPick={(layout) => {
              editor.addPage(editor.pageIndex, layout)
              close()
            }}
          />
        {/snippet}
      </Popover>
    </div>
  {:else}
    <div class="flex shrink-0 flex-col">
      <button
        type="button"
        data-add-slide
        title={label('add')}
        aria-label={label('add')}
        onclick={() => editor.addPage()}
        class="flex h-16 w-16 items-center justify-center rounded-lg border-2 border-dashed border-ink-200 text-ink-400 transition-colors hover:border-brand-400 hover:text-brand-600"
      >
        <Icon icon={Plus} size={16} />
      </button>
      <div class="mt-1 text-center text-[10px] text-transparent select-none">+</div>
    </div>
  {/if}
</div>
