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
    Play,
    Plus,
    type IconNode,
  } from 'lucide'
  import { tick } from 'svelte'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { resolveKind } from '../../export/html/kind'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import { ui } from '../uiState.svelte'
  import { fitCanvas } from '../actions'
  import ZoomSlider from './ZoomSlider.svelte'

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
  const folded = $derived(railed ? ui.railCollapsed : ui.pagesCollapsed)

  /** Fit width, "|<>|": lucide's move-horizontal arrow between two bars */
  const FIT_WIDTH: IconNode = [
    ['path', { d: 'M3 5v14' }],
    ['path', { d: 'M21 5v14' }],
    ['path', { d: 'M7 12h10' }],
    ['path', { d: 'm10 9-3 3 3 3' }],
    ['path', { d: 'm14 9 3 3-3 3' }],
  ]
  /** Fit page: a square with lucide move's arrows pointing out on all four sides */
  const FIT_PAGE: IconNode = [
    ['rect', { x: '8', y: '8', width: '8', height: '8', rx: '1' }],
    ['path', { d: 'M12 5V2' }],
    ['path', { d: 'm9.5 4.5 2.5-2.5 2.5 2.5' }],
    ['path', { d: 'M12 19v3' }],
    ['path', { d: 'm9.5 19.5 2.5 2.5 2.5-2.5' }],
    ['path', { d: 'M5 12H2' }],
    ['path', { d: 'm4.5 9.5-2.5 2.5 2.5 2.5' }],
    ['path', { d: 'M19 12h3' }],
    ['path', { d: 'm19.5 9.5 2.5 2.5-2.5 2.5' }],
  ]

  /** Reset zoom to 100 %: "100" in a circle, drawn like a lucide icon */
  const ZOOM_100: IconNode = [
    ['circle', { cx: '12', cy: '12', r: '10' }],
    ['path', { d: 'M5.5 9.5 7.5 8v8', 'stroke-width': '1.5' }],
    ['ellipse', { cx: '11.5', cy: '12', rx: '2', ry: '4', 'stroke-width': '1.5' }],
    ['ellipse', { cx: '17', cy: '12', rx: '2', ry: '4', 'stroke-width': '1.5' }],
  ]

  /** a tooltip with its shortcut, in this system's key names: "Fit width (Ctrl+Alt+0)" */
  const withKeys = (label: string, keys: string) =>
    `${label} (${platformShortcuts(keys, locale.current)})`

  const percent = $derived(Math.round(editor.zoom * 100))
  /** the percentage being typed; null: the label shows */
  let typed = $state<string | null>(null)
  let field = $state<HTMLInputElement>()

  async function editPercent() {
    typed = String(percent)
    await tick()
    field?.focus()
    field?.select()
  }
  /** apply the typed percent (clamped by the store); no number or no change restores */
  function applyPercent() {
    if (typed === null) return
    const n = Number.parseFloat(typed)
    typed = null
    if (Number.isFinite(n) && n !== percent) editor.zoomTo(n / 100)
  }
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

  <div data-zoom-group class="ml-auto flex items-center gap-0.5 sm:ml-0">
    <IconBtn
      label={t('Present')}
      title={t('Present full screen (Ctrl+Alt+P)')}
      onclick={() => (ui.presenting = true)}
      class="hidden h-7 w-7 sm:flex"
      data-status-present
    >
      <Icon icon={Play} size={14} />
    </IconBtn>
    <IconBtn label={t('Zoom out')} onclick={() => editor.zoomBy(1 / 1.2)} class="h-7 w-7">
      <Icon icon={Minus} size={14} />
    </IconBtn>
    <ZoomSlider class="hidden sm:flex" />
    <IconBtn label={t('Zoom in')} onclick={() => editor.zoomBy(1.2)} class="h-7 w-7">
      <Icon icon={Plus} size={14} />
    </IconBtn>
    {#if typed === null}
      <button
        type="button"
        data-zoom-percent
        title={t('Zoom level')}
        aria-label={t('Zoom level')}
        onclick={editPercent}
        class="w-12 rounded-md py-1 text-center font-semibold tabular-nums text-ink-700 transition-colors hover:bg-ink-100"
      >
        {percent}%
      </button>
    {:else}
      <input
        bind:this={field}
        bind:value={typed}
        data-zoom-percent-field
        type="text"
        inputmode="numeric"
        title={t('Zoom level')}
        aria-label={t('Zoom level')}
        class="w-12 rounded-md border border-ink-200 bg-surface py-0.5 text-center font-semibold tabular-nums text-ink-800 outline-none focus:border-brand-400"
        onkeydown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            applyPercent()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            typed = null
          }
        }}
        onblur={applyPercent}
      />
    {/if}
    <IconBtn
      label={t('Reset zoom to 100%')}
      title={withKeys(t('Reset zoom to 100%'), '⌥⌘1')}
      disabled={editor.zoom === 1}
      onclick={() => editor.zoomTo(1)}
      class="h-7 w-7"
    >
      <Icon icon={ZOOM_100} size={14} />
    </IconBtn>
    <IconBtn
      label={t('Fit width')}
      title={withKeys(t('Fit width'), '⌥⌘0')}
      onclick={() => fitCanvas('width')}
      class="h-7 w-7"
    >
      <Icon icon={FIT_WIDTH} size={14} />
    </IconBtn>
    <IconBtn
      label={t('Fit width & height')}
      title={withKeys(t('Fit width & height'), '⌘0')}
      onclick={() => fitCanvas('page')}
      class="h-7 w-7"
    >
      <Icon icon={FIT_PAGE} size={14} />
    </IconBtn>
  </div>
</div>
