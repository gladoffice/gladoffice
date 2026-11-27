<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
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
  import { docStaged } from '../../stage/edit'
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

  /** Slim footer: page indicator + zoom controls. */
  /** a deck folds its slides (rail, or strip on a phone) for itself; elsewhere the page strip */
  const deck = $derived(resolveKind(editor.doc) === 'deck')
  /** the continuous stage: a deck's, a video's or a website page's (never an app screen's) */
  const staged = $derived(docStaged(editor.doc) || resolveKind(editor.doc) === 'site')
  const folded = $derived(deck ? ui.railCollapsed : ui.pagesFolded(isVideo(editor.doc)))

  /** a tooltip with its shortcut, in this system's key names: "Fit width (Ctrl+Alt+0)" */
  const tip = (label: string, keys?: string) => ({
    title: keys ? `${label} (${platformShortcuts(keys, locale.current)})` : label,
  })
  /** a video's pages are its scenes (docs/spec/video.md, 2) */
  const scenes = $derived(isVideo(editor.doc))
</script>

<div class="status-bar" role="group" aria-label={t('Status bar')}>
  <button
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

  <div class="views">
    {#if resolveKind(editor.doc) === 'deck'}
      <IconBtn
        label={editor.masterView ? t('Close Master View') : t('Slide Master')}
        data-command={editor.masterView
          ? 'panel.status.Close Master View'
          : 'panel.status.Slide Master'}
        active={!!editor.masterView}
        onclick={() => {
          ui.sorter = false
          ui.stage = false
          if (editor.masterView) editor.closeMasterView()
          else editor.enterMasterView()
        }}
      >
        <span data-slide-master-toggle class="icon-hook"
          ><Icon icon={PanelsTopLeft} size={14} /></span
        >
      </IconBtn>
      <IconBtn
        label={ui.outline ? t('Normal') : t('Outline view')}
        data-command={ui.outline ? 'panel.status.Normal' : 'panel.status.Outline view'}
        active={ui.outline}
        onclick={() => {
          ui.sorter = false
          ui.stage = false
          ui.outline = !ui.outline
        }}
      >
        <span data-outline-toggle class="icon-hook"><Icon icon={ListTree} size={14} /></span>
      </IconBtn>
      <IconBtn
        label={t('Reading View')}
        data-command="panel.status.Reading View"
        onclick={() => {
          ui.reading = true
          ui.presenting = true
        }}
      >
        <span data-reading-view class="icon-hook"><Icon icon={BookOpen} size={14} /></span>
      </IconBtn>
      <IconBtn
        label={ui.sorter ? t('Normal') : t('Slide Sorter')}
        data-command={ui.sorter ? 'panel.status.Normal' : 'panel.status.Slide Sorter'}
        active={ui.sorter}
        onclick={() => {
          ui.outline = false
          ui.stage = false
          ui.sorter = !ui.sorter
        }}
      >
        <Icon icon={LayoutGrid} size={14} />
      </IconBtn>
    {/if}
    {#if staged && !editor.masterView}
      <!-- Page mode / Stage mode (docs/spec/slides-stage.md, 4.1): decks and website pages -->
      <IconBtn
        label={t('Stage|continuous stage')}
        data-command="panel.status.stage"
        active={ui.stage}
        onclick={() => {
          ui.sorter = false
          ui.outline = false
          ui.stage = !ui.stage
        }}
      >
        <span data-stage-toggle class="icon-hook"><Icon icon={Mountain} size={14} /></span>
      </IconBtn>
    {/if}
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
      <!-- the last control before Zoom out (editors.md, Keyboard shortcuts button) -->
      <ShortcutsButton
        label={t('Keyboard shortcuts')}
        class="shortcuts"
        onclick={() => (ui.dialog = 'shortcuts')}
      />
    {/snippet}
  </ZoomGroup>
</div>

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

  .views {
    margin-left: auto;
    display: none;
    align-items: center;
    gap: 0.25rem;
  }

  @media (width >= 40rem) {
    .dot,
    .page-size {
      display: inline;
    }

    .views {
      display: flex;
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
