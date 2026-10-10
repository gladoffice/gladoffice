<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import {
    Copy,
    FilePlus2,
    Image as ImageIcon,
    LayoutTemplate,
    Palette,
    Table2,
    Trash2,
  } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { deletePageWithUndo } from '../actions'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import { ui } from '../uiState.svelte'
  import RecolorPanel from './RecolorPanel.svelte'
  import BackgroundPanel from './BackgroundPanel.svelte'
  import LayoutGrid from '../pickers/LayoutGrid.svelte'
  import { layoutsOf } from '../../layouts/layouts'
  import { resolveKind } from '../../export/html/kind'

  /** Toolbar with nothing selected: page background, whole-design colors, pages, bulk create. */
  const pageCount = $derived(editor.doc.pages.length)
</script>

<span class="shrink-0 text-xs font-semibold text-ink-400">{t('Background')}</span>
<ColorPickerPopover
  label="Page background color"
  allowGradient
  value={editor.page.background}
  onChange={(fill) => editor.setPageBackground(fill, { transient: true })}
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
{/if}

<ToolbarDivider />
<span class="shrink-0 text-xs font-medium tabular-nums text-ink-400">
  {t('Page {n} / {total}', { n: editor.pageIndex + 1, total: pageCount })}
</span>
<IconBtn label={t('Add page')} onclick={() => editor.addPage()}>
  <Icon icon={FilePlus2} size={15} />
</IconBtn>
<IconBtn label={t('Duplicate page')} onclick={() => editor.duplicatePage(editor.pageIndex)}>
  <Icon icon={Copy} size={15} />
</IconBtn>
<IconBtn
  label={t('Delete page')}
  disabled={pageCount <= 1}
  onclick={() => deletePageWithUndo(editor.pageIndex)}
>
  <Icon icon={Trash2} size={15} />
</IconBtn>

<div class="ml-auto flex shrink-0 items-center gap-1.5">
  <button
    type="button"
    title={t('Fill {{placeholders}} from a spreadsheet to make one page per row')}
    onclick={() => (ui.dialog = 'bulk')}
    class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50"
  >
    <Icon icon={Table2} size={14} />
    {t('Bulk create')}
  </button>
</div>
