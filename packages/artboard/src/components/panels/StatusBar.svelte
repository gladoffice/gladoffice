<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import {
    BookOpen,
    GalleryHorizontal,
    Keyboard,
    LayoutGrid,
    ListTree,
    Minus,
    PanelsTopLeft,
    Plus,
  } from 'lucide'
  import { resolveKind } from '../../export/html/kind'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { ui } from '../uiState.svelte'

  /** Slim footer: page indicator + zoom controls. */
  const narrow = new MediaQuery('(max-width: 639px)')
  /** a deck on a wide window folds its slide rail; elsewhere the page strip */
  const railed = $derived(resolveKind(editor.doc) === 'deck' && !narrow.current)
  const folded = $derived(railed ? ui.railCollapsed : ui.pagesCollapsed)
</script>

<div
  class="flex h-9 shrink-0 items-center gap-2 border-t border-ink-100 bg-surface px-3 text-xs text-ink-500"
>
  <button
    type="button"
    onclick={() => (railed ? ui.toggleRail() : ui.togglePages())}
    aria-pressed={!folded}
    title={folded ? t('Show pages') : t('Hide pages')}
    class="flex items-center gap-1.5 rounded-md px-1.5 py-1 font-medium transition-colors hover:bg-ink-100 {folded
      ? 'text-ink-500'
      : 'text-brand-600'}"
  >
    <Icon icon={GalleryHorizontal} size={14} />
    {t('Page {n} / {total}', { n: editor.pageIndex + 1, total: editor.doc.pages.length })}
  </button>
  <span class="hidden text-ink-300 sm:inline">·</span>
  <span class="hidden sm:inline">
    {editor.doc.width} × {pageHeight(editor.doc, editor.page)} px
  </span>

  <div class="ml-auto hidden items-center gap-1 sm:flex">
    {#if resolveKind(editor.doc) === 'deck'}
      <IconBtn
        label={editor.masterView ? t('Close Master View') : t('Slide Master')}
        active={!!editor.masterView}
        onclick={() => {
          ui.sorter = false
          if (editor.masterView) editor.closeMasterView()
          else editor.enterMasterView()
        }}
        class="h-7 w-7"
      >
        <span data-slide-master-toggle class="contents"
          ><Icon icon={PanelsTopLeft} size={14} /></span
        >
      </IconBtn>
      <IconBtn
        label={ui.outline ? t('Normal') : t('Outline view')}
        active={ui.outline}
        onclick={() => {
          ui.sorter = false
          ui.outline = !ui.outline
        }}
        class="h-7 w-7"
      >
        <span data-outline-toggle class="contents"><Icon icon={ListTree} size={14} /></span>
      </IconBtn>
      <IconBtn
        label={t('Reading View')}
        onclick={() => {
          ui.reading = true
          ui.presenting = true
        }}
        class="h-7 w-7"
      >
        <span data-reading-view class="contents"><Icon icon={BookOpen} size={14} /></span>
      </IconBtn>
      <IconBtn
        label={ui.sorter ? t('Normal') : t('Slide Sorter')}
        active={ui.sorter}
        onclick={() => {
          ui.outline = false
          ui.sorter = !ui.sorter
        }}
        class="h-7 w-7"
      >
        <Icon icon={LayoutGrid} size={14} />
      </IconBtn>
    {/if}
    <IconBtn
      label={t('Keyboard shortcuts (?)')}
      onclick={() => (ui.dialog = 'shortcuts')}
      class="h-7 w-7"
    >
      <Icon icon={Keyboard} size={14} />
    </IconBtn>
  </div>

  <div class="ml-auto flex items-center gap-1 sm:ml-0">
    <IconBtn label={t('Zoom out')} onclick={() => editor.zoomBy(1 / 1.2)} class="h-7 w-7">
      <Icon icon={Minus} size={14} />
    </IconBtn>
    <button
      type="button"
      title={t('Reset zoom to 100%')}
      onclick={() => editor.zoomBy(1 / editor.zoom)}
      class="w-14 rounded-md py-1 text-center font-semibold text-ink-700 transition-colors hover:bg-ink-100"
    >
      {Math.round(editor.zoom * 100)}%
    </button>
    <IconBtn label={t('Zoom in')} onclick={() => editor.zoomBy(1.2)} class="h-7 w-7">
      <Icon icon={Plus} size={14} />
    </IconBtn>
    <button
      type="button"
      title={t('Fit page to screen')}
      onclick={() => editor.fit()}
      class="rounded-md px-2 py-1 font-medium text-ink-700 transition-colors hover:bg-ink-100"
    >
      {t('Fit')}
    </button>
  </div>
</div>
