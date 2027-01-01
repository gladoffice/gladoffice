<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import {
    Copy,
    FilePlus2,
    Image as ImageIcon,
    Languages,
    LayoutTemplate,
    Palette,
    Table2,
    Trash2,
  } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { addScene, deletePageWithUndo } from '../actions'
  import { isVideo } from '../../video/model'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
  import { ui } from '../uiState.svelte'
  import RecolorPanel from './RecolorPanel.svelte'
  import BackgroundPanel from './BackgroundPanel.svelte'
  import { annotate } from '@gladoffice/annotate/state'
  import { translatesHere } from '@gladoffice/platform/ai-mode'
  import { recordUncaughtError } from '@gladoffice/platform/error-report'
  import LayoutGrid from '../pickers/LayoutGrid.svelte'
  import { layoutsOf } from '../../layouts/layouts'
  import { resolveKind } from '../../export/html/kind'
  import { bulkButtonShown } from '../../utils/bulk'
  import { preview } from '../responsive/preview.svelte'

  /** Toolbar with nothing selected: page background, whole-design colors, pages, bulk create. */
  const pageCount = $derived(editor.doc.pages.length)
  // Slides' AI review, loaded with a provider; a failed load hides it and is kept for Report on
  // GitHub (docs/spec/quality.md, Bug reports), with no toast
  const loadSlideReview = () =>
    import('./SlideReview.svelte').catch((error: unknown) => {
      recordUncaughtError(error)
      throw error
    })
</script>

<span class="caption">{t('Background')}</span>
<ColorPickerPopover
  label="Page background color"
  allowGradient
  value={editor.page.background}
  onChange={(fill) => editor.setPageBackground(fill)}
  texture={editor.page.backgroundImage?.texture ? editor.page.backgroundImage : null}
  onTexture={(image) => editor.setPageBackgroundImage(image ?? undefined)}
/>
<!-- Format Background: a picture, background graphics, reset, apply to all -->
<Popover width={264}>
  {#snippet trigger(open)}
    <button
      type="button"
      data-format-background
      data-command="toolbar.page.Format background"
      title={t('Format background')}
      aria-label={t('Format background')}
      class="format-bg {open ? 'open' : ''}"
    >
      <Icon icon={ImageIcon} size={14} />
    </button>
  {/snippet}
  {#snippet children()}
    <BackgroundPanel />
  {/snippet}
</Popover>
<!-- every color of the design in one place: edit one everywhere, or swap the whole palette -->
<Popover width={288}>
  {#snippet trigger(open)}
    <button
      type="button"
      title={t('Design colors — change a color everywhere')}
      data-command="toolbar.page.Colors"
      class="artboard-tool-btn {open ? 'open' : ''}"
    >
      <Icon icon={Palette} size={14} />
      {t('Colors')}
    </button>
  {/snippet}
  {#snippet children()}
    <RecolorPanel />
  {/snippet}
</Popover>

{#if resolveKind(editor.doc) === 'deck'}
  <!-- Change Layout: placeholders move by role, everything else stays -->
  <Popover width={300}>
    {#snippet trigger(open)}
      <button
        type="button"
        data-change-layout
        data-command="toolbar.page.Layout"
        title={t('Layout')}
        class="artboard-tool-btn {open ? 'open' : ''}"
      >
        <Icon icon={LayoutTemplate} size={14} />
        {t('Layout')}
      </button>
    {/snippet}
    {#snippet children(close)}
      {#if editor.doc.template}
        <LazyPart part={lazyParts.suggestedLayouts} onPick={close} />
      {/if}
      <LayoutGrid
        builtIn={!editor.doc.layouts?.length}
        layouts={layoutsOf(editor.doc)}
        width={editor.doc.width}
        height={editor.doc.height}
        current={editor.page.layout}
        onPick={(layout) => {
          editor.applyPageLayout(layout)
          close()
        }}
      />
    {/snippet}
  </Popover>
  <!-- Review › Spelling and Translate, by the user's AI provider -->
  {#if annotate.app}
    {#await loadSlideReview() then { default: SlideReview }}
      <SlideReview />
    {:catch}<!-- no AI review when its code cannot load; kept for Report on GitHub -->{/await}
  {/if}
{/if}
{#if annotate.app && (translatesHere() ? ['deck', 'design'] : ['design']).includes(resolveKind(editor.doc))}
  <!-- in Slides the menu of AI review has it, while there is one -->
  <span
    class={resolveKind(editor.doc) === 'deck'
      ? 'gladoffice-ai-absent'
      : translatesHere()
        ? ''
        : 'gladoffice-ai gladoffice-ai-direct'}
  >
    <button
      type="button"
      data-translate-document
      data-command="toolbar.page.Translate document"
      class="artboard-tool-btn"
      disabled={!!editor.masterView}
      onclick={() => (ui.dialog = 'translate')}
    >
      <Icon icon={Languages} size={14} />
      {t('Translate document…')}
    </button>
  </span>
{/if}

<ToolbarDivider />
<span class="counter">
  {isVideo(editor.doc)
    ? t('Scene {n} / {total}', { n: editor.pageIndex + 1, total: pageCount })
    : t('Page {n} / {total}', { n: editor.pageIndex + 1, total: pageCount })}
</span>
<IconBtn
  label={isVideo(editor.doc) ? t('Add scene') : t('Add page')}
  data-command={isVideo(editor.doc) ? 'toolbar.page.Add scene' : 'toolbar.page.Add page'}
  onclick={() => addScene()}
>
  <Icon icon={FilePlus2} size={15} />
</IconBtn>
<IconBtn
  label={isVideo(editor.doc) ? t('Duplicate scene') : t('Duplicate page')}
  data-command={isVideo(editor.doc)
    ? 'toolbar.page.Duplicate scene'
    : 'toolbar.page.Duplicate page'}
  onclick={() => editor.duplicatePage(editor.pageIndex)}
>
  <Icon icon={Copy} size={15} />
</IconBtn>
<IconBtn
  label={isVideo(editor.doc) ? t('Delete scene') : t('Delete page')}
  data-command={isVideo(editor.doc) ? 'toolbar.page.Delete scene' : 'toolbar.page.Delete page'}
  disabled={pageCount <= 1}
  onclick={() => deletePageWithUndo(editor.pageIndex)}
>
  <Icon icon={Trash2} size={15} />
</IconBtn>

<div class="end">
  {#if preview.kind === 'site' && preview.bp === 'desktop' && !editor.page.autoLayout}
    {#await import('../responsive/PageLayoutButton.svelte') then { default: PageLayoutButton }}
      <PageLayoutButton />
    {/await}
  {/if}
  {#if bulkButtonShown(resolveKind(editor.doc), editor.page)}
    <button
      type="button"
      title={t('Fill {{placeholders}} from a spreadsheet to make one page per row')}
      data-command="toolbar.page.Bulk create"
      onclick={() => (ui.dialog = 'bulk')}
      class="bulk"
    >
      <Icon icon={Table2} size={14} />
      {t('Bulk create')}
    </button>
  {/if}
</div>

<style>
  .gladoffice-ai {
    display: contents;
  }

  .caption {
    flex-shrink: 0;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-400);
  }

  .format-bg {
    display: flex;
    height: 2rem;
    width: 2rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .format-bg:hover {
      background-color: var(--color-ink-50);
    }
  }

  .open {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .counter {
    flex-shrink: 0;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }

  .end {
    margin-inline-start: auto;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
  }

  .bulk {
    display: flex;
    height: 2rem;
    flex-shrink: 0;
    cursor: pointer;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.625rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .bulk:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
