<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { ChevronDown, ChevronRight, Copy, Eye, EyeOff, Plus, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { isVideo } from '../../video/model'
  import { shownName, t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import {
    addScene,
    clickFormatBackground,
    deletePageWithUndo,
    insertElements,
    pickBackgroundPicture,
  } from '../actions'
  import { newComment } from '../canvas/contextMenu'
  import { showContextMenu, toast } from '../overlays.svelte'
  import { sectionRanges } from '../../sections/sections'
  import { copiedSlides } from '../../store/slideClipboard'
  import { createImage } from '../../utils/factory'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import Icon from '../ui/Icon.svelte'
  import Popover from '../ui/Popover.svelte'
  import LayoutGrid from '../pickers/LayoutGrid.svelte'
  import { layoutsOf, nextLayout } from '../../layouts/layouts'
  import { resolveKind } from '../../export/html/kind'
  import { ui } from '../uiState.svelte'
  import { RAIL_CHROME } from './paneSize'
  import { dropLineStyle, PageDrag } from './pageDrag.svelte'

  /**
   * Page thumbnails: switch, duplicate, delete, reorder, add. A strip under the canvas
   * for designs; for decks (`vertical`), PowerPoint's slide rail beside it.
   */
  let { vertical = false }: { vertical?: boolean } = $props()

  const drag = new PageDrag(() => (vertical ? 'y' : 'x'))

  const doc = $derived(editor.doc)

  // sections: where each starts, how many slides it holds, which slides are folded away
  const ranges = $derived(sectionRanges(doc))
  const sectionAt = $derived(new Map(ranges.map((r) => [r.pages[0] ?? -1, r.section])))
  const sectionSize = $derived(new Map(ranges.map((r) => [r.section.id, r.pages.length])))
  const folded = $derived(
    new Set(ranges.filter((r) => r.section.collapsed).flatMap((r) => r.pages)),
  )
  let renaming = $state<string | null>(null)

  /** a section's menu, PowerPoint's */
  function sectionMenu(x: number, y: number, id: string) {
    const k = ranges.findIndex((r) => r.section.id === id)
    showContextMenu(x, y, [
      { label: t('Rename section'), onClick: () => (renaming = id) },
      { label: t('Remove section'), onClick: () => editor.removeSection(id) },
      {
        label: t('Remove section and slides'),
        danger: true,
        disabled: (sectionSize.get(id) ?? 0) >= doc.pages.length,
        onClick: () => editor.removeSection(id, true),
      },
      { label: t('Remove all sections'), onClick: () => editor.removeAllSections() },
      'divider',
      { label: t('Move section up'), disabled: k <= 0, onClick: () => editor.moveSection(id, -1) },
      {
        label: t('Move section down'),
        disabled: k >= ranges.length - 1,
        onClick: () => editor.moveSection(id, 1),
      },
      'divider',
      { label: t('Collapse all'), onClick: () => editor.collapseSections(true) },
      { label: t('Expand all'), onClick: () => editor.collapseSections(false) },
    ])
  }

  /** Add Section before the current slide, and name it there */
  function newSection() {
    renaming = editor.addSection(t('Untitled section'))
  }
  const targetWidth = $derived(
    vertical
      ? ui.railShown - RAIL_CHROME
      : doc.width >= doc.height
        ? 96
        : Math.round((96 * doc.width * 1.2) / doc.height),
  )
  const label = (key: 'item' | 'duplicate' | 'delete' | 'add', n = 0) =>
    vertical
      ? {
          item: t('Slide {n}', { n }),
          duplicate: t('Duplicate slide'),
          delete: t('Delete slide'),
          add: t('New slide'),
        }[key]
      : isVideo(editor.doc)
        ? {
            item: t('Scene {n}', { n }),
            duplicate: t('Duplicate scene'),
            delete: t('Delete scene'),
            add: t('Add scene'),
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

  /**
   * the slide rail's menu, PowerPoint's: cut, copy, the three paste options; new,
   * duplicate, delete; add section; reset; background; hide; new comment
   */
  function slideMenu(x: number, y: number, i: number) {
    const page = editor.doc.pages[i]
    // the menu acts on every chosen slide when the one clicked is among them
    const chosen = editor.chosenPages.includes(i) ? editor.chosenPages : [i]
    const all = chosen.length >= editor.doc.pages.length
    /** a command of the slide clicked, shown on the canvas first */
    const onSlide = (fn: () => void) => () => {
      editor.setPageIndex(i)
      editor.clearSelection()
      fn()
    }
    showContextMenu(x, y, [
      {
        label: t('Cut'),
        disabled: all,
        onClick: () => {
          editor.copyPage()
          removePages(chosen)
        },
      },
      { label: t('Copy'), onClick: () => editor.copyPage() },
      { label: t('Paste'), disabled: !copiedSlides(), onClick: () => editor.pastePages(i) },
      {
        label: t('Paste: keep source formatting'),
        disabled: !copiedSlides(),
        onClick: () => editor.pastePages(i, 'source'),
      },
      {
        label: t('Paste as image'),
        disabled: !copiedSlides(),
        onClick: () => void pasteAsPicture(),
      },
      'divider',
      {
        label: label('add'),
        onClick: () =>
          editor.addPage(i, vertical ? nextLayout(layoutsOf(editor.doc), page?.layout) : undefined),
      },
      { label: label('duplicate'), onClick: () => editor.duplicatePages(chosen) },
      {
        label: label('delete'),
        danger: true,
        disabled: all,
        onClick: () => removePages(chosen),
      },
      'divider',
      {
        label: t('Add section'),
        onClick: () => {
          editor.setPageIndex(i)
          newSection()
        },
      },
      'divider',
      ...(doc.pages[i]?.layout
        ? [{ label: t('Reset slide'), onClick: () => void editor.resetSlide(i) }]
        : []),
      {
        label: t('Format background…'),
        onClick: onSlide(() => setTimeout(() => clickFormatBackground())),
      },
      { label: t('Change background image…'), onClick: onSlide(pickBackgroundPicture) },
      {
        label: page?.hidden ? t('Show slide') : t('Hide slide'),
        onClick: () => editor.setPagesHidden(!page?.hidden, chosen),
      },
      'divider',
      { label: t('New comment'), onClick: onSlide(newComment) },
    ])
  }

  /** delete chosen slides, with Undo on the toast; the last slide always stays */
  function removePages(indexes: number[]) {
    if (!indexes.length || indexes.length >= editor.doc.pages.length) return
    if (indexes.length === 1) return deletePageWithUndo(indexes[0]!)
    editor.deletePages(indexes)
    toast(t('Slides deleted'), { action: { label: t('Undo'), onClick: () => editor.undo() } })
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
        if (key === 'x') removePages(editor.chosenPages)
      }
      return
    }
    if (editor.masterView) {
      // the master and its layouts: arrows only
    } else if ((e.ctrlKey || e.metaKey) && key === 'a') {
      e.preventDefault()
      e.stopPropagation()
      editor.chooseAllPages()
      return
    } else if (
      (e.key === 'Delete' || e.key === 'Backspace') &&
      !(e.target as HTMLElement).closest('input, textarea')
    ) {
      e.preventDefault()
      e.stopPropagation()
      removePages(editor.chosenPages)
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
    // Shift extends the chosen slides, as PowerPoint
    const next = Math.max(0, Math.min(doc.pages.length - 1, to[e.key]!))
    if (e.shiftKey && !editor.masterView) editor.choosePage(next, 'extend')
    else editor.setPageIndex(next)
  }
  $effect(() => {
    if (!vertical || !rail) return
    // by its index: slides in a collapsed section have no thumbnail
    rail
      .querySelector(`[data-page-index="${editor.pageIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  })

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
  ondragover={(e) => drag.over(e, e.currentTarget)}
  ondragleave={(e) => drag.leave(e, e.currentTarget)}
  ondrop={(e) => drag.finish(e)}
  style:width={vertical ? `${ui.railShown}px` : undefined}
  class="artboard-scroll flex shrink-0 bg-surface {vertical
    ? 'flex-col gap-3 overflow-y-auto border-e border-ink-100 p-3 outline-none'
    : 'items-end gap-2 overflow-x-auto border-t border-ink-100 px-3 py-2'}"
>
  {#each doc.pages as page, i (page.id)}
    {@const active = i === editor.pageIndex}
    {@const chosen = !active && editor.pageRange.includes(page.id)}
    {@const section = vertical && !editor.masterView ? sectionAt.get(i) : undefined}
    {#if section}
      <!-- a section header: click folds it, double-click renames it, right-click for its menu -->
      <div
        class="flex shrink-0 items-center gap-1 text-xs font-semibold text-ink-600"
        data-section={section.name}
      >
        <button
          type="button"
          class="rounded p-0.5 hover:bg-ink-100"
          aria-label={section.collapsed ? t('Expand section') : t('Collapse section')}
          aria-expanded={!section.collapsed}
          onclick={() => editor.collapseSections(!section.collapsed, section.id)}
        >
          <Icon icon={section.collapsed ? ChevronRight : ChevronDown} size={12} />
        </button>
        {#if renaming === section.id}
          <!-- svelte-ignore a11y_autofocus -->
          <input
            autofocus
            class="min-w-0 flex-1 rounded border border-brand-400 bg-surface px-1 py-0.5"
            value={section.name}
            aria-label={t('Section name')}
            onkeydown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') renaming = null
            }}
            onblur={(e) => {
              if (renaming === section.id) editor.renameSection(section.id, e.currentTarget.value)
              renaming = null
            }}
          />
        {:else}
          <button
            type="button"
            class="min-w-0 flex-1 truncate text-left"
            ondblclick={() => (renaming = section.id)}
            oncontextmenu={(e) => {
              e.preventDefault()
              sectionMenu(e.clientX, e.clientY, section.id)
            }}
            onclick={() => editor.collapseSections(!section.collapsed, section.id)}
            >{shownName(section.name)}
            <span class="font-normal text-ink-400">({sectionSize.get(section.id) ?? 0})</span
            ></button
          >
        {/if}
      </div>
    {/if}
    {#if !(vertical && folded.has(i) && !active)}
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
          data-page-index={i}
          data-page-id={page.id}
          data-chosen={chosen || active || undefined}
          data-hidden-slide={page.hidden || undefined}
          title={editor.masterView
            ? shownName(page.name ?? '')
            : page.hidden
              ? `${label('item', i + 1)} · ${t('Hidden slide')}`
              : label('item', i + 1)}
          draggable={!editor.masterView}
          ondragstart={(e) => drag.start(e, i)}
          ondragend={() => drag.end()}
          onclick={(e) =>
            editor.choosePage(
              i,
              editor.masterView
                ? 'only'
                : e.shiftKey
                  ? 'extend'
                  : e.ctrlKey || e.metaKey
                    ? 'toggle'
                    : 'only',
            )}
          oncontextmenu={(e) => {
            e.preventDefault()
            if (!editor.chosenPages.includes(i)) editor.setPageIndex(i)
            if (!editor.masterView) slideMenu(e.clientX, e.clientY, i)
          }}
          onkeydown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') editor.setPageIndex(i)
          }}
          class="group relative cursor-pointer rounded-md bg-surface transition-shadow {active
            ? 'ring-2 ring-brand-500'
            : chosen
              ? 'ring-2 ring-brand-300'
              : 'ring-1 ring-ink-200 hover:ring-ink-300'}"
        >
          {#if drag.drop?.index === i}
            <!-- where the dragged pages will land -->
            <div
              data-page-drop
              aria-hidden="true"
              class="pointer-events-none absolute z-10 rounded-full bg-brand-500"
              style={dropLineStyle(drag.drop, vertical ? 'y' : 'x', vertical ? 12 : 8)}
            ></div>
          {/if}
          <div
            class="flex {vertical
              ? ''
              : 'h-16'} items-center overflow-hidden rounded-md {page.hidden ? 'opacity-40' : ''}"
          >
            <!-- a long web page shows its first screen -->
            <PageThumbnail
              {page}
              width={doc.width}
              height={Math.min(pageHeight(doc, page), doc.height)}
              {targetWidth}
              number={i + 1}
              defer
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
                class="{PAGE_BTN} hover:text-danger"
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
    {/if}
  {/each}

  {#if editor.masterView}
    <!-- the master and its layouts: no slides to add here -->
  {:else if resolveKind(doc) === 'deck'}
    <!-- a new slide takes the current slide's layout (Title and Content after a title);
         the menu picks another, as PowerPoint's New Slide gallery -->
    <div class="flex shrink-0 gap-1 {vertical ? 'ms-[22px]' : 'items-center'}">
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
            builtIn={!editor.doc.layouts?.length}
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
        onclick={() => addScene()}
        class="flex h-16 w-16 items-center justify-center rounded-lg border-2 border-dashed border-ink-200 text-ink-400 transition-colors hover:border-brand-400 hover:text-brand-600"
      >
        <Icon icon={Plus} size={16} />
      </button>
      <div class="mt-1 text-center text-[10px] text-transparent select-none">+</div>
    </div>
  {/if}
</div>
