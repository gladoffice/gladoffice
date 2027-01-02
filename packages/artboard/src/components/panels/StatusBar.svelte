<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import {
    BookOpen,
    GalleryHorizontal,
    LayoutGrid,
    ListTree,
    Mountain,
    PanelsTopLeft,
    Play,
  } from 'lucide'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { locale } from '../../i18n/locale.svelte'
  import { resolveKind } from '../../export/html/kind'
  import { docHoldsFlyThrough } from '../../fly-through/edit'
  import { editor, MAX_ZOOM, MIN_ZOOM } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { pageHeight } from '../../utils/pages'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import { ui } from '../uiState.svelte'
  import { isVideo } from '../../video/model'
  import { fitCanvas } from '../actions'
  import { preview } from '../responsive/preview.svelte'
  import ZoomGroup from '@gladoffice/ui/svelte/ZoomGroup.svelte'
  import ShortcutsButton from '@gladoffice/ui/svelte/ShortcutsButton.svelte'
  import ToolbarOverflow, { type ToolbarGroup } from '@gladoffice/ui/svelte/ToolbarOverflow.svelte'

  /** Slim footer: page indicator + zoom controls. */
  /** a deck folds its slides (rail, or strip on a phone) for itself; elsewhere the page strip */
  const deck = $derived(resolveKind(editor.doc) === 'deck')
  /** the fly-through: a deck's, a video's or a website page's (never an app screen's) */
  const supportsFlyThrough = $derived(
    docHoldsFlyThrough(editor.doc) || resolveKind(editor.doc) === 'site',
  )
  const folded = $derived(deck ? ui.railCollapsed : ui.pagesFolded(isVideo(editor.doc)))

  /** a tooltip with its shortcut, in this system's key names: "Fit width (Ctrl+Alt+0)" */
  const tip = (label: string, keys?: string) => ({
    title: keys ? `${label} (${platformShortcuts(keys, locale.current)})` : label,
  })
  /** a video's pages are its scenes (docs/spec/video.md, 2) */
  const scenes = $derived(isVideo(editor.doc))

  /** each view: its name, command id and action, for its button and its More (…) row */
  const masterView = $derived({
    label: editor.masterView ? t('Close Master View') : t('Slide Master'),
    command: editor.masterView ? 'panel.status.Close Master View' : 'panel.status.Slide Master',
    run: () => {
      ui.sorter = false
      ui.flyThrough = false
      if (editor.masterView) editor.closeMasterView()
      else editor.enterMasterView()
    },
  })
  const outlineView = $derived({
    label: ui.outline ? t('Normal') : t('Outline view'),
    command: ui.outline ? 'panel.status.Normal' : 'panel.status.Outline view',
    run: () => {
      ui.sorter = false
      ui.flyThrough = false
      ui.outline = !ui.outline
    },
  })
  const readingView = $derived({
    label: t('Reading View'),
    command: 'panel.status.Reading View',
    run: () => {
      ui.reading = true
      ui.presenting = true
    },
  })
  const sorterView = $derived({
    label: ui.sorter ? t('Normal') : t('Slide Sorter'),
    command: ui.sorter ? 'panel.status.Normal' : 'panel.status.Slide Sorter',
    run: () => {
      ui.outline = false
      ui.flyThrough = false
      ui.sorter = !ui.sorter
    },
  })
  const flyThroughView = $derived({
    label: t('Fly-through|fly-through'),
    command: 'panel.status.fly-through',
    run: () => {
      ui.sorter = false
      ui.outline = false
      ui.flyThrough = !ui.flyThrough
    },
  })
  /** the views this document shows: one group of the shared toolbar, whose rows fold into More */
  const shownViews = $derived([
    ...(deck ? [masterView, outlineView, readingView, sorterView] : []),
    ...(supportsFlyThrough && !editor.masterView ? [flyThroughView] : []),
  ])
  const viewGroups: ToolbarGroup[] = $derived(
    shownViews.length
      ? [
          {
            id: 'views',
            content: viewButtons,
            items: () => shownViews.map(({ label, command, run }) => ({ label, command, run })),
          },
        ]
      : [],
  )
</script>

<div class="status-bar" data-status-bar role="group" aria-label={t('Status bar')}>
  <!-- its text is the canvas's name too -->
  <button
    id="artboard-page-number"
    type="button"
    onclick={() => ui.toggleStrip(deck, scenes)}
    aria-pressed={!folded}
    data-command="panel.status.Pages"
    title={scenes
      ? folded
        ? t('Show scenes')
        : t('Hide scenes')
      : folded
        ? t('Show pages')
        : t('Hide pages')}
    class="pages-toggle"
    class:folded
  >
    <Icon icon={GalleryHorizontal} size={14} />
    {scenes
      ? t('Scene {n} / {total}', { n: editor.pageIndex + 1, total: editor.doc.pages.length })
      : t('Page {n} / {total}', { n: editor.pageIndex + 1, total: editor.doc.pages.length })}
  </button>
  <span class="dot" aria-hidden="true">·</span>
  <span class="page-size">
    {editor.doc.width} × {pageHeight(editor.doc, editor.page)} px
  </span>

  <!-- the view buttons; on a phone they fold into More (…) at the bar's end, as the shared
       toolbar folds its groups (docs/spec/command-search.md, Narrow screens) -->
  <div class="views">
    <ToolbarOverflow groups={viewGroups} label={t('View')} moreLabel={t('More')} />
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
      fitViewport: t('Fit viewport'),
      fitPage: t('Fit width & height'),
    }}
    {tip}
    onZoomTo={(z) => editor.zoomTo(z)}
    onZoomOut={() => editor.zoomBy(1 / 1.2)}
    onZoomIn={() => editor.zoomBy(1.2)}
    onFitWidth={() => fitCanvas('width')}
    onFitViewport={preview.offered ? () => fitCanvas('viewport') : undefined}
    onFitPage={() => fitCanvas('page')}
    class="zoom"
    buttonClass="zoom-btn"
    sliderClass="zoom-slider-wide"
    percentClass="zoom-percent"
    fieldClass="zoom-field"
  >
    {#snippet before()}
      <ShortcutsButton
        label={t('Keyboard shortcuts')}
        class="shortcuts"
        onclick={() => (ui.dialog = 'shortcuts')}
      />
      <!-- Present, right after Keyboard shortcuts, is the last control before Zoom out
           (editors.md, Keyboard shortcuts button) -->
      <IconBtn
        label={isVideo(editor.doc) ? t('Play full screen') : t('Present')}
        title={isVideo(editor.doc) ? t('Play full screen (⌥⌘P)') : t('Present full screen (⌥⌘P)')}
        onclick={() => (ui.presenting = true)}
        class="present"
        data-status-present
        data-command={isVideo(editor.doc)
          ? 'panel.status.Play full screen'
          : 'panel.status.Present'}
      >
        <Icon icon={Play} size={14} />
      </IconBtn>
    {/snippet}
  </ZoomGroup>
</div>

<!-- the view buttons, the toolbar group above -->
{#snippet viewButtons()}
  {#if deck}
    <IconBtn
      label={masterView.label}
      data-command={masterView.command}
      active={!!editor.masterView}
      onclick={masterView.run}
    >
      <span data-slide-master-toggle class="icon-hook"><Icon icon={PanelsTopLeft} size={14} /></span
      >
    </IconBtn>
    <IconBtn
      label={outlineView.label}
      data-command={outlineView.command}
      active={ui.outline}
      onclick={outlineView.run}
    >
      <span data-outline-toggle class="icon-hook"><Icon icon={ListTree} size={14} /></span>
    </IconBtn>
    <IconBtn label={readingView.label} data-command={readingView.command} onclick={readingView.run}>
      <span data-reading-view class="icon-hook"><Icon icon={BookOpen} size={14} /></span>
    </IconBtn>
    <IconBtn
      label={sorterView.label}
      data-command={sorterView.command}
      active={ui.sorter}
      onclick={sorterView.run}
    >
      <Icon icon={LayoutGrid} size={14} />
    </IconBtn>
  {/if}
  {#if supportsFlyThrough && !editor.masterView}
    <!-- Page mode / Fly-through mode (docs/spec/fly-through.md, 4.1): decks and website pages -->
    <IconBtn
      label={flyThroughView.label}
      data-command={flyThroughView.command}
      active={ui.flyThrough}
      onclick={flyThroughView.run}
    >
      <span data-fly-through-toggle class="icon-hook"><Icon icon={Mountain} size={14} /></span>
    </IconBtn>
  {/if}
{/snippet}

<style>
  .status-bar {
    display: flex;
    height: 2.25rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.5rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding-inline: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .pages-toggle {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.375rem;
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    font-weight: 500;
    color: var(--color-brand-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .pages-toggle.folded {
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .pages-toggle:hover {
      background-color: var(--color-ink-100);
    }
  }

  .dot,
  .page-size {
    display: none;
  }

  .dot {
    color: var(--color-ink-300);
  }

  /* a phone: the views fold into More (…) at the bar's end; the row is only as wide as that
     button, so the shared toolbar folds every view (docs/spec/command-search.md, Narrow
     screens) */
  .views {
    order: 1;
    display: flex;
  }

  .views :global(.gladoffice-toolbar-overflow) {
    flex: none;
    width: 1.75rem;
  }

  @media (width >= 40rem) {
    .dot,
    .page-size {
      display: inline;
    }

    /* beside open panels or on a tablet the views fold into More first, then the size is cut:
       the zoom buttons at the end stay in the window */
    .views {
      order: 0;
      flex: 1;
      min-width: 1.75rem;
    }

    .pages-toggle {
      flex: none;
    }

    .page-size {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .views :global(.gladoffice-toolbar-overflow) {
      flex: 1;
      width: auto;
      justify-content: end;
    }
  }

  .icon-hook {
    display: contents;
  }

  /* Present (an IconBtn) and the zoom group (@gladoffice/ui ZoomGroup) take these classes
     as props */
  .status-bar :global(.present),
  .status-bar :global(.shortcuts) {
    display: none;
  }

  .status-bar :global(.zoom) {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 0.125rem;
  }

  .status-bar :global(.zoom-slider-wide) {
    display: none;
  }

  @media (width >= 40rem) {
    .status-bar :global(.present),
    .status-bar :global(.shortcuts) {
      display: flex;
    }

    .status-bar :global(.zoom) {
      margin-left: 0;
    }

    .status-bar :global(.zoom-slider-wide) {
      display: flex;
    }
  }

  /* IconBtn's look at the status bar's size (docs/spec/editors.md, Status bar zoom group) */
  .status-bar :global(.zoom-btn) {
    display: flex;
    height: 1.75rem;
    width: 1.75rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .status-bar :global(.zoom-btn:disabled) {
    pointer-events: none;
  }

  .status-bar :global(.zoom-percent) {
    width: 3rem;
    border-radius: 0.375rem;
    padding-block: 0.25rem;
    text-align: center;
    font-weight: 600;
    color: var(--color-ink-700);
    font-variant-numeric: tabular-nums;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .status-bar :global(.zoom-btn:hover),
    .status-bar :global(.zoom-percent:hover) {
      background-color: var(--color-ink-100);
    }
  }

  .status-bar :global(.zoom-field) {
    width: 3rem;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-block: 0.125rem;
    text-align: center;
    font-weight: 600;
    color: var(--color-ink-800);
    font-variant-numeric: tabular-nums;
  }

  /* the editor's keyboard-focus ring (editor.css) still wins while focused, as before */
  .status-bar :global(.zoom-field:not(:focus-visible)) {
    outline-style: none;
  }

  .status-bar :global(.zoom-field:focus) {
    border-color: var(--color-brand-400);
  }
</style>
