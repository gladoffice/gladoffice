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
    newPageAfter,
    pickBackgroundPicture,
  } from '../actions'
  import { newComment } from '../canvas/contextMenu'
  import { errorToast, showContextMenu, toast } from '../overlays.svelte'
  import { sectionRanges } from '../../sections/sections'
  import { copiedSlides } from '../../store/slideClipboard'
  import { createImage } from '../../utils/factory'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import { pageShot } from '../../stage/shot'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Popover from '../ui/Popover.svelte'
  import LayoutGrid from '../pickers/LayoutGrid.svelte'
  import { layoutsOf, nextLayout } from '../../layouts/layouts'
  import { resolveKind } from '../../export/html/kind'
  import { isGenerated } from '../../site/standard'
  import { ui } from '../uiState.svelte'
  import { RAIL_CHROME } from './paneSize'
  import { dropLineStyle, PageDrag } from './pageDrag.svelte'
  import StandardPagesBlock from './StandardPagesBlock.svelte'

  /**
   * Page thumbnails: switch, duplicate, delete, reorder, add. A strip under the canvas
   * for designs; for decks (`vertical`), PowerPoint's slide rail beside it.
   */
  let { vertical = false }: { vertical?: boolean } = $props()

  const drag = new PageDrag(() => (vertical ? 'y' : 'x'))

  const doc = $derived(editor.doc)
  const kind = $derived(resolveKind(doc))
  const website = $derived(kind === 'site')
  let postDetailsIndex = $state<number>()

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
   * The page menu, including the slide rail's commands and the website's page actions.
   */
  function pageMenu(x: number, y: number, i: number) {
    const page = doc.pages[i]!
    if (website && isGenerated(page)) {
      showContextMenu(x, y, [
        { label: t('Convert to ordinary page'), onClick: () => editor.standard.convert(i) },
      ])
      return
    }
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
      ...(website && page.role === 'article'
        ? [{ label: t('Post details…'), onClick: () => (postDetailsIndex = i) }, 'divider' as const]
        : []),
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
  class="artboard-scroll pages-bar"
  class:vertical
>
  {#each doc.pages as page, i (page.id)}
    {@const active = i === editor.pageIndex}
    {@const chosen = !active && editor.pageRange.includes(page.id)}
    {@const section = vertical && !editor.masterView ? sectionAt.get(i) : undefined}
    {@const generated = website && isGenerated(page)}
    {#if section}
      <!-- a section header: click folds it, double-click renames it, right-click for its menu -->
      <div class="section-head" data-section={section.name}>
        <button
          type="button"
          class="section-toggle"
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
            class="section-name-input"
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
            class="section-name"
            ondblclick={() => (renaming = section.id)}
            oncontextmenu={(e) => {
              e.preventDefault()
              sectionMenu(e.clientX, e.clientY, section.id)
            }}
            onclick={() => editor.collapseSections(!section.collapsed, section.id)}
            >{shownName(section.name)}
            <span class="section-count">({sectionSize.get(section.id) ?? 0})</span></button
          >
        {/if}
      </div>
    {/if}
    {#if !(vertical && folded.has(i) && !active)}
      <div class="page-row" class:vertical>
        {#if vertical}
          <div class="page-number" class:active class:struck={page.hidden}>
            {i + 1}
          </div>
        {/if}
        <!-- the page and its buttons side by side, not one inside the other
             (docs/spec/accessibility.md, Names, roles and states) -->
        <div class="page-thumb-wrap">
          <div
            role="button"
            tabindex="0"
            data-page-thumb
            data-page-index={i}
            data-page-id={page.id}
            data-chosen={chosen || active || undefined}
            data-hidden-slide={page.hidden || undefined}
            data-auto-generated={generated ? '' : undefined}
            aria-label={generated ? `${label('item', i + 1)} · ${t('Auto-generated')}` : undefined}
            title={editor.masterView
              ? shownName(page.name ?? '')
              : page.hidden
                ? `${label('item', i + 1)} · ${t('Hidden slide')}`
                : label('item', i + 1)}
            draggable={!editor.masterView && !generated}
            ondragstart={generated ? undefined : (e) => drag.start(e, i)}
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
              if (!editor.masterView) pageMenu(e.clientX, e.clientY, i)
            }}
            onkeydown={(e) => {
              // PowerPoint: Enter on a thumbnail adds a page after it; Space opens it
              if (e.key === 'Enter' && !editor.masterView) {
                e.preventDefault()
                e.stopPropagation()
                newPageAfter(i)
              } else if (e.key === 'Enter' || e.key === ' ') editor.setPageIndex(i)
            }}
            class="page-thumb"
            class:active
            class:chosen
          >
            {#if drag.drop?.index === i}
              <!-- where the dragged pages will land -->
              <div
                data-page-drop
                aria-hidden="true"
                class="page-drop"
                style={dropLineStyle(drag.drop, vertical ? 'y' : 'x', vertical ? 12 : 8)}
              ></div>
            {/if}
            <div class="thumb-frame" class:strip={!vertical} class:faded={page.hidden}>
              <!-- a long web page shows its first screen -->
              <PageThumbnail
                {page}
                width={doc.width}
                height={Math.min(pageHeight(doc, page), doc.height)}
                {targetWidth}
                number={i + 1}
                stage={pageShot(doc, page, 'still', true)}
                defer
              />
            </div>
            {#if generated}
              <span class="generated-badge">{t('Auto-generated')}</span>
            {/if}
          </div>
          {#if !generated}
            <div class="page-actions" class:master={editor.masterView}>
              <button
                type="button"
                title={label('duplicate')}
                aria-label={label('duplicate')}
                onclick={(e) => {
                  e.stopPropagation()
                  editor.duplicatePage(i)
                }}
                class="page-btn"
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
                  class="page-btn"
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
                  class="page-btn delete"
                >
                  <Icon icon={Trash2} size={11} />
                </button>
              {/if}
            </div>
          {/if}
        </div>
        {#if !vertical}
          <div class="page-label" class:active>
            {i + 1}
          </div>
        {/if}
      </div>
    {/if}
  {/each}

  {#if editor.masterView}
    <!-- the master and its layouts: no slides to add here -->
  {:else if kind === 'deck'}
    <!-- a new slide takes the current slide's layout (Title and Content after a title);
         the menu picks another, as PowerPoint's New Slide gallery -->
    <div class="add-row" class:vertical role="group" aria-label={t('Slides')}>
      <button
        type="button"
        data-add-slide
        data-command="pages.Add page"
        onclick={() => newPageAfter()}
        class="add-slide"
      >
        <Icon icon={Plus} size={14} />
        {label('add')}
      </button>
      <Popover width={300} align="start">
        {#snippet trigger(open)}
          <button
            type="button"
            data-add-slide-layout
            data-command="pages.New slide with layout"
            aria-label={t('New slide with layout')}
            title={t('New slide with layout')}
            class="add-slide-layout"
            class:open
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
    <div class="add-scene" role="group" aria-label={isVideo(doc) ? t('Scenes') : t('Pages')}>
      <div class="add-row">
        <button
          type="button"
          data-add-slide
          data-command="pages.Add page"
          title={label('add')}
          aria-label={label('add')}
          onclick={() => addScene()}
          class="add-scene-btn"
        >
          <Icon icon={Plus} size={16} />
        </button>
        {#if website}
          <Popover width={180}>
            {#snippet trigger(open)}
              <button
                type="button"
                data-add-page-menu
                aria-label={t('Add page')}
                title={t('Add page')}
                class="add-slide-layout add-page-menu"
                class:open
              >
                <Icon icon={ChevronDown} size={14} />
              </button>
            {/snippet}
            {#snippet children(close)}
              <div class="add-page-options">
                <button
                  type="button"
                  onclick={() => {
                    close()
                    addScene()
                  }}>{t('Add page')}</button
                >
                <button
                  type="button"
                  data-new-article
                  onclick={() => {
                    close()
                    editor.standard
                      .addArticle()
                      .catch((error) => errorToast(t('The design could not be changed.'), error))
                  }}>{t('New article')}</button
                >
              </div>
            {/snippet}
          </Popover>
        {/if}
      </div>
      <div class="add-scene-spacer" aria-hidden="true">&nbsp;</div>
    </div>
    {#if website}
      <StandardPagesBlock
        compact
        value={doc.site?.standardPages}
        onChange={(value) => editor.standard.setSwitches(value)}
      />
    {/if}
  {/if}
</div>

{#if website && postDetailsIndex !== undefined}
  {#await import('../dialogs/SiteSettingsDialog.svelte') then dialog}
    <dialog.PostDetailsDialog
      index={postDetailsIndex}
      onClose={() => (postDetailsIndex = undefined)}
    />
  {/await}
{/if}

<style>
  .pages-bar {
    display: flex;
    flex-shrink: 0;
    background-color: var(--color-surface);
  }

  .pages-bar.vertical {
    flex-direction: column;
    gap: 0.75rem;
    overflow-y: auto;
    border-inline-end-style: solid;
    border-inline-end-width: 1px;
    border-color: var(--color-ink-100);
    padding: 0.75rem;
    outline-style: none;
  }

  /* the rail takes the keys (copy, paste, Delete): its keyboard focus shows, inside its edge
     (docs/spec/accessibility.md, Keyboard › Focus shows) */
  .pages-bar.vertical:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .pages-bar:not(.vertical) {
    align-items: flex-end;
    gap: 0.5rem;
    overflow-x: auto;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
  }

  /* a section header */
  .section-head {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
  }

  .section-toggle {
    border-radius: 0.25rem;
    padding: 0.125rem;
  }

  @media (hover: hover) {
    .section-toggle:hover {
      background-color: var(--color-ink-100);
    }
  }

  .section-name-input {
    min-width: 0;
    flex: 1;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-brand-400);
    background-color: var(--color-surface);
    padding-inline: 0.25rem;
    padding-block: 0.125rem;
  }

  .section-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
  }

  .section-count {
    font-weight: 400;
    color: var(--color-ink-400);
  }

  /* a page: its number beside it (vertical) or below it */
  .page-row {
    display: flex;
    flex-shrink: 0;
  }

  .page-row.vertical {
    flex-direction: row;
    align-items: flex-start;
    gap: 0.375rem;
  }

  .page-row:not(.vertical) {
    flex-direction: column;
  }

  .page-number {
    width: 1rem;
    padding-top: 0.125rem;
    text-align: end;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .page-number.struck {
    text-decoration-line: line-through;
  }

  .page-label {
    margin-top: 0.25rem;
    text-align: center;
    font-size: 10px;
  }

  .page-number,
  .page-label {
    color: var(--color-ink-400);
  }

  .page-number.active,
  .page-label.active {
    font-weight: 600;
    color: var(--color-brand-600);
  }

  .page-thumb-wrap {
    position: relative;
  }

  .page-thumb {
    position: relative;
    cursor: pointer;
    border-radius: 0.375rem;
    background-color: var(--color-surface);
    box-shadow: 0 0 0 1px var(--color-ink-200);
    transition-property: box-shadow;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .page-thumb:not(.active, .chosen):hover {
      box-shadow: 0 0 0 1px var(--color-ink-300);
    }
  }

  .page-thumb.chosen {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .page-thumb.active {
    box-shadow: 0 0 0 2px var(--color-brand-500);
  }

  .page-drop {
    pointer-events: none;
    position: absolute;
    z-index: 10;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-brand-500);
  }

  .thumb-frame {
    display: flex;
    align-items: center;
    overflow: hidden;
    border-radius: 0.375rem;
  }

  .thumb-frame.strip {
    height: 4rem;
  }

  .thumb-frame.faded {
    opacity: 40%;
  }

  .generated-badge {
    position: absolute;
    inset-inline: 0;
    bottom: 0;
    padding: 0.125rem 0.25rem;
    border-radius: 0 0 0.375rem 0.375rem;
    background: var(--color-ink-100);
    color: var(--color-ink-800);
    font-size: 0.625rem;
    text-align: center;
    overflow-wrap: anywhere;
  }

  /* Duplicate, Hide and Delete show on the page's hover */
  .page-actions {
    position: absolute;
    top: 0.25rem;
    right: 0.25rem;
    display: flex;
    gap: 0.125rem;
    opacity: 0%;
    transition-property: opacity;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .page-actions.master {
    display: none;
  }

  .page-btn {
    display: flex;
    height: 1.25rem;
    width: 1.25rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.25rem;
    background-color: color-mix(in oklab, var(--color-surface) 90%, transparent);
    color: var(--color-ink-600);
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }

  /* a keyboard focus on one of them shows them too */
  .page-actions:focus-within {
    opacity: 100%;
  }

  @media (hover: hover) {
    .page-thumb-wrap:hover .page-actions {
      opacity: 100%;
    }

    .page-btn:hover {
      color: var(--color-brand-600);
    }

    .page-btn.delete:hover {
      color: var(--color-danger);
    }
  }

  /* New slide, and New slide with layout */
  .add-row {
    display: flex;
    flex-shrink: 0;
    gap: 0.25rem;
  }

  .add-row.vertical {
    margin-inline-start: 22px;
  }

  .add-row:not(.vertical) {
    align-items: center;
  }

  .add-slide,
  .add-slide-layout,
  .add-scene-btn {
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    border-style: dashed;
    border-width: 2px;
    border-color: var(--color-ink-200);
    color: var(--color-ink-500);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .add-slide {
    height: 2.25rem;
    flex: 1;
    gap: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
  }

  .add-slide-layout {
    height: 2.25rem;
    width: 2rem;
  }

  .add-slide-layout.open {
    border-color: var(--color-brand-400);
    color: var(--color-brand-600);
  }

  .add-page-menu {
    height: 4rem;
    width: 1.5rem;
  }

  .add-page-options {
    display: grid;
    padding: 0.25rem;
  }

  .add-page-options button {
    padding: 0.375rem 0.5rem;
    border-radius: var(--radius-sm);
    color: var(--color-ink-800);
    font-size: 0.8125rem;
    text-align: start;
    cursor: pointer;
  }

  .add-page-options button:hover {
    background: var(--color-ink-100);
  }

  .add-scene {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
  }

  .add-scene-btn {
    height: 4rem;
    width: 4rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .add-slide:hover,
    .add-slide-layout:hover,
    .add-scene-btn:hover {
      border-color: var(--color-brand-400);
      color: var(--color-brand-600);
    }
  }

  .add-scene-spacer {
    margin-top: 0.25rem;
    text-align: center;
    font-size: 10px;
    -webkit-user-select: none;
    user-select: none;
  }
</style>
