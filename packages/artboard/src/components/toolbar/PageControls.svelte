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

<span class="shrink-0 text-xs font-semibold text-ink-400">{t('Background')}</span>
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
      class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ink-200 text-ink-700 transition-colors hover:bg-ink-50 {open
        ? 'ring-2 ring-brand-300'
        : ''}"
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
      class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 {open
        ? 'ring-2 ring-brand-300'
        : ''}"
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
      <button
        type="button"
        data-themes
        title={t('Themes')}
        class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 {open
          ? 'ring-2 ring-brand-300'
          : ''}"
      >
        <Icon icon={SwatchBook} size={14} />
        {t('Themes')}
      </button>
    {/snippet}
    {#snippet children(close)}
      <div class="grid grid-cols-2 gap-2 p-3" data-theme-gallery>
        {#each THEMES as theme (theme.name)}
          {@const current = themeOf(editor.doc).name === theme.name}
          <button
            type="button"
            data-theme={theme.name}
            aria-pressed={current}
            class="flex flex-col gap-1 rounded-lg border p-2 text-left transition-colors hover:border-brand-300 {current
              ? 'border-brand-400 bg-brand-50/60'
              : 'border-ink-100'}"
            onclick={() => {
              editor.mapDocument((d) => applyTheme(d, theme))
              close()
            }}
          >
            <span class="flex items-baseline justify-between gap-1">
              <span
                class="truncate text-sm text-ink-900"
                style:font-family="'{theme.fonts.major}', sans-serif">Aa</span
              >
              <span class="truncate text-[11px] font-medium text-ink-600">{t(theme.name!)}</span>
            </span>
            <span class="flex overflow-hidden rounded">
              {#each ['accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const as slot (slot)}
                <span class="h-3 flex-1" style:background={theme.colors[slot]}></span>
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
        class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 {open
          ? 'ring-2 ring-brand-300'
          : ''}"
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
<span class="shrink-0 text-xs font-medium tabular-nums text-ink-400">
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

<div class="ms-auto flex shrink-0 items-center gap-1.5">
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
      class="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50"
    >
      <Icon icon={Table2} size={14} />
      {t('Bulk create')}
    </button>
  {/if}
</div>
