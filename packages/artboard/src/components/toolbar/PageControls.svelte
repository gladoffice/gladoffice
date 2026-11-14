<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import {
    Copy,
    FilePlus2,
    Image as ImageIcon,
    LayoutTemplate,
    SwatchBook,
    Palette,
    Table2,
    Trash2,
  } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { addScene, deletePageWithUndo } from '../actions'
  import { isVideo } from '../../video/model'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import { ui } from '../uiState.svelte'
  import RecolorPanel from './RecolorPanel.svelte'
  import BackgroundPanel from './BackgroundPanel.svelte'
  import SlideReview from './SlideReview.svelte'
  import LayoutGrid from '../pickers/LayoutGrid.svelte'
  import { layoutsOf } from '../../layouts/layouts'
  import { resolveKind } from '../../export/html/kind'
  import { bulkButtonShown } from '../../utils/bulk'
  import { applyTheme, THEMES, themeOf } from '../../utils/theme'
  import { preview } from '../responsive/preview.svelte'

  /** Toolbar with nothing selected: page background, whole-design colors, pages, bulk create. */
  const pageCount = $derived(editor.doc.pages.length)
</script>

<span class="caption">{t('Background')}</span>
<ColorPickerPopover
  label="Page background color"
  allowGradient
  value={editor.page.background}
  onChange={(fill) => editor.setPageBackground(fill, { transient: true })}
  texture={editor.page.backgroundImage?.texture ? editor.page.backgroundImage : null}
  onTexture={(image, transient) => editor.setPageBackgroundImage(image ?? undefined, { transient })}
/>
<!-- Format Background: a picture, background graphics, reset, apply to all -->
<Popover width={264}>
  {#snippet trigger(open)}
    <button
      type="button"
      data-format-background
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
      class="tool {open ? 'open' : ''}"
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
  <!-- Design › Themes: colours and fonts on every slide -->
  <Popover width={300}>
    {#snippet trigger(open)}
      <button type="button" data-themes title={t('Themes')} class="tool {open ? 'open' : ''}">
        <Icon icon={SwatchBook} size={14} />
        {t('Themes')}
      </button>
    {/snippet}
    {#snippet children(close)}
      <div class="themes" data-theme-gallery>
        {#each THEMES as theme (theme.name)}
          {@const current = themeOf(editor.doc).name === theme.name}
          <button
            type="button"
            data-theme={theme.name}
            aria-pressed={current}
            class="theme {current ? 'current' : ''}"
            onclick={() => {
              editor.mapDocument((d) => applyTheme(d, theme))
              close()
            }}
          >
            <span class="theme-head">
              <span class="sample" style:font-family="'{theme.fonts.major}', sans-serif">Aa</span>
              <span class="theme-name">{t(theme.name!)}</span>
            </span>
            <span class="accents">
              {#each ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const as slot (slot)}
                <span class="accent" style:background={theme.colors[slot]}></span>
              {/each}
            </span>
          </button>
        {/each}
      </div>
    {/snippet}
  </Popover>
  <!-- Change Layout: placeholders move by role, everything else stays -->
  <Popover width={300}>
    {#snippet trigger(open)}
      <button
        type="button"
        data-change-layout
        title={t('Layout')}
        class="tool {open ? 'open' : ''}"
      >
        <Icon icon={LayoutTemplate} size={14} />
        {t('Layout')}
      </button>
    {/snippet}
    {#snippet children(close)}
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
  <SlideReview />
{/if}

<ToolbarDivider />
<span class="counter">
  {isVideo(editor.doc)
    ? t('Scene {n} / {total}', { n: editor.pageIndex + 1, total: pageCount })
    : t('Page {n} / {total}', { n: editor.pageIndex + 1, total: pageCount })}
</span>
<IconBtn label={isVideo(editor.doc) ? t('Add scene') : t('Add page')} onclick={() => addScene()}>
  <Icon icon={FilePlus2} size={15} />
</IconBtn>
<IconBtn
  label={isVideo(editor.doc) ? t('Duplicate scene') : t('Duplicate page')}
  onclick={() => editor.duplicatePage(editor.pageIndex)}
>
  <Icon icon={Copy} size={15} />
</IconBtn>
<IconBtn
  label={isVideo(editor.doc) ? t('Delete scene') : t('Delete page')}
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
      onclick={() => (ui.dialog = 'bulk')}
      class="bulk"
    >
      <Icon icon={Table2} size={14} />
      {t('Bulk create')}
    </button>
  {/if}
</div>

<style>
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

  .tool {
    display: flex;
    height: 2rem;
    flex-shrink: 0;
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
    .tool:hover {
      background-color: var(--color-ink-50);
    }
  }

  .themes {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
    padding: 0.75rem;
  }

  .theme {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    padding: 0.5rem;
    text-align: left;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .theme:hover {
      border-color: var(--color-brand-300);
    }
  }

  .current {
    border-color: var(--color-brand-400);
    background-color: color-mix(in oklab, var(--color-brand-50) 60%, transparent);
  }

  .theme-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.25rem;
  }

  .sample {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-900);
  }

  .theme-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    font-weight: 500;
    color: var(--color-ink-600);
  }

  .accents {
    display: flex;
    overflow: hidden;
    border-radius: 0.25rem;
  }

  .accent {
    height: 0.75rem;
    flex: 1;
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
