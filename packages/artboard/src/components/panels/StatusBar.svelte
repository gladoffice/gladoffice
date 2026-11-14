<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import {
    BookOpen,
    GalleryHorizontal,
    Keyboard,
    LayoutGrid,
    ListTree,
    PanelsTopLeft,
    Play,
  } from 'lucide'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { resolveKind } from '../../export/html/kind'
  import { editor, MAX_ZOOM, MIN_ZOOM } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import { ui } from '../uiState.svelte'
  import { isVideo } from '../../video/model'
  import { fitCanvas } from '../actions'
  import ZoomGroup from '@gladoffice/ui/svelte/ZoomGroup.svelte'

  /** Slim footer: page indicator + zoom controls. */
  /** a phone-width window (the editor's own breakpoint); read from the width so test
   * environments without matchMedia work */
  let width = $state(typeof window === 'undefined' ? 1280 : window.innerWidth)
  $effect(() => {
    const read = () => (width = window.innerWidth)
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  })
  const narrow = {
    get current() {
      return width < 640
    },
  }
  /** a deck on a wide window folds its slide rail; elsewhere the page strip */
  const railed = $derived(resolveKind(editor.doc) === 'deck' && !narrow.current)
  const folded = $derived(railed ? ui.railCollapsed : ui.pagesFolded(isVideo(editor.doc)))

  /** IconBtn's look at the status bar's size (docs/spec/editors.md, Status bar zoom group) */
  const BUTTON =
    'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-700 transition-colors hover:bg-ink-100 disabled:pointer-events-none'

  /** a tooltip with its shortcut, in this system's key names: "Fit width (Ctrl+Alt+0)" */
  const tip = (label: string, keys?: string) => ({
    title: keys ? `${label} (${platformShortcuts(keys, locale.current)})` : label,
  })
  /** a video's pages are its scenes (docs/spec/video.md, 2) */
  const scenes = $derived(isVideo(editor.doc))
</script>

<div
  class="flex h-9 shrink-0 items-center gap-2 border-t border-ink-100 bg-surface px-3 text-xs text-ink-500"
>
  <button
    type="button"
    onclick={() => (railed ? ui.toggleRail() : ui.togglePages(scenes))}
    aria-pressed={!folded}
    title={scenes
      ? folded
        ? t('Show scenes')
        : t('Hide scenes')
      : folded
        ? t('Show pages')
        : t('Hide pages')}
    class="flex items-center gap-1.5 rounded-md px-1.5 py-1 font-medium transition-colors hover:bg-ink-100 {folded
      ? 'text-ink-500'
      : 'text-brand-600'}"
  >
    <Icon icon={GalleryHorizontal} size={14} />
    {scenes
      ? t('Scene {n} / {total}', { n: editor.pageIndex + 1, total: editor.doc.pages.length })
      : t('Page {n} / {total}', { n: editor.pageIndex + 1, total: editor.doc.pages.length })}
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

  <ZoomGroup
    zoom={editor.zoom}
    min={MIN_ZOOM}
    max={MAX_ZOOM}
    labels={{
      zoom: t('Zoom'),
      zoomOut: t('Zoom out'),
      zoomIn: t('Zoom in'),
      zoomLevel: t('Zoom level'),
      fitWidth: t('Fit width'),
      fitPage: t('Fit width & height'),
    }}
    {tip}
    onZoomTo={(z) => editor.zoomTo(z)}
    onZoomOut={() => editor.zoomBy(1 / 1.2)}
    onZoomIn={() => editor.zoomBy(1.2)}
    onFitWidth={() => fitCanvas('width')}
    onFitPage={() => fitCanvas('page')}
    class="ml-auto flex items-center gap-0.5 sm:ml-0"
    buttonClass={BUTTON}
    sliderClass="hidden sm:flex"
    percentClass="w-12 rounded-md py-1 text-center font-semibold tabular-nums text-ink-700 transition-colors hover:bg-ink-100"
    fieldClass="w-12 rounded-md border border-ink-200 bg-surface py-0.5 text-center font-semibold tabular-nums text-ink-800 outline-none focus:border-brand-400"
  >
    {#snippet before()}
      <IconBtn
        label={isVideo(editor.doc) ? t('Play full screen') : t('Present')}
        title={isVideo(editor.doc)
          ? t('Play full screen (Ctrl+Alt+P)')
          : t('Present full screen (Ctrl+Alt+P)')}
        onclick={() => (ui.presenting = true)}
        class="hidden h-7 w-7 sm:flex"
        data-status-present
      >
        <Icon icon={Play} size={14} />
      </IconBtn>
    {/snippet}
  </ZoomGroup>
</div>
