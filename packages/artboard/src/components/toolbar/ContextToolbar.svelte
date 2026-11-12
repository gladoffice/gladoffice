<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import {
    AlignCenterHorizontal,
    AlignCenterVertical,
    AlignEndHorizontal,
    AlignEndVertical,
    AlignHorizontalDistributeCenter,
    AlignStartHorizontal,
    AlignStartVertical,
    AlignVerticalDistributeCenter,
    Blend,
    ChevronDown,
    ChevronsDown,
    ChevronsUp,
    ChevronUp,
    Copy,
    Group,
    Lock,
    LockOpen,
    PaintBucket,
    Paintbrush,
    Trash2,
    Ungroup,
  } from 'lucide'
  import { editor, type AlignOp, type ReorderOp } from '../../store/editorStore.svelte'
  import { ui } from '../uiState.svelte'
  import type {
    ImageElement,
    LineElement,
    ShapeElement,
    TableElement,
    TextElement,
  } from '../../types'
  import { t } from '../../i18n'
  import { copyStyleAction, deleteWithUndo, pasteStyleAction } from '../actions'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import ImageControls from './ImageControls.svelte'
  import LineControls from './LineControls.svelte'
  import LinkPopover from './LinkPopover.svelte'
  import PageControls from './PageControls.svelte'
  import ShapeControls from './ShapeControls.svelte'
  import SliderRow from './SliderRow.svelte'
  import TableControls from './TableControls.svelte'
  import ChartControls from './ChartControls.svelte'
  import MediaControls from './MediaControls.svelte'
  import EmbedControls from './EmbedControls.svelte'
  import Model3dControls from '../../model3d/Model3dControls.svelte'
  import FormControls from './FormControls.svelte'
  import TextControls from './TextControls.svelte'
  import { GHOST_BTN } from './shared'
  import { preview } from '../responsive/preview.svelte'
  import { keepsItsGroup, writeLayout } from '../responsive/actions'
  import FrameControls from '../responsive/FrameControls.svelte'
  import { effectiveElement } from '../../layout/breakpoints'

  /**
   * Context-sensitive properties bar under the TopBar. Shows page controls with
   * nothing selected, otherwise the controls common to the selected element
   * type(s) plus the shared arrange/opacity/lock/duplicate/delete cluster.
   */
  const els = $derived(editor.selectedElements)
  const ids = $derived(els.map((e) => e.id))
  const first = $derived(els[0])
  const single = $derived(els.length === 1)
  const allOf = (type: string) => els.every((e) => e.type === type)
  /** Position's fields at a preview width: the element there (its offsets as stored, its
   * size as laid out), written to that breakpoint */
  const shownBox = $derived.by(() => {
    if (!first || !preview.active) return first
    const eff = effectiveElement(first, preview.bp)
    const box = preview.layout?.boxes.get(first.id)
    return { x: eff.x, y: eff.y, width: box?.width ?? eff.width, height: box?.height ?? eff.height }
  })
  const setBox = (
    id: string,
    patch: { x?: number; y?: number; width?: number; height?: number },
  ) => (preview.bp === 'desktop' ? editor.updateElements([id], patch) : writeLayout(id, patch))

  const ALIGN_BUTTONS: { op: AlignOp; label: string; icon: typeof Copy }[] = [
    { op: 'left', label: 'Align left', icon: AlignStartVertical },
    { op: 'centerH', label: 'Align center', icon: AlignCenterVertical },
    { op: 'right', label: 'Align right', icon: AlignEndVertical },
    { op: 'top', label: 'Align top', icon: AlignStartHorizontal },
    { op: 'centerV', label: 'Align middle', icon: AlignCenterHorizontal },
    { op: 'bottom', label: 'Align bottom', icon: AlignEndHorizontal },
  ]

  const ORDER_BUTTONS: { op: ReorderOp; label: string; icon: typeof Copy }[] = [
    { op: 'front', label: 'Bring to front', icon: ChevronsUp },
    { op: 'forward', label: 'Bring forward', icon: ChevronUp },
    { op: 'backward', label: 'Send backward', icon: ChevronDown },
    { op: 'back', label: 'Send to back', icon: ChevronsDown },
  ]

  const SECTION = 'mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-400'
  const DISTRIBUTE =
    'flex items-center justify-center gap-1.5 rounded-lg border border-ink-200 py-1.5 text-xs font-medium text-ink-600 transition-colors hover:bg-ink-50'
</script>

<div
  class="artboard-scroll flex h-12 shrink-0 items-center gap-1.5 overflow-x-auto border-b border-ink-100 bg-surface px-3"
>
  {#if !first}
    <PageControls />
  {:else if els.some((e) => e.locked)}
    <!-- locked elements expose only the unlock affordance -->
    <span class="shrink-0 text-xs font-semibold text-ink-400">{t('Locked — unlock to edit')}</span>
    <div class="ml-auto">
      <IconBtn
        label={t('Unlock')}
        active
        onclick={() => editor.updateElements(ids, { locked: false })}
      >
        <Icon icon={Lock} size={15} />
      </IconBtn>
    </div>
  {:else}
    {#if single && first.type === 'table'}
      <!-- a cell being edited takes the text controls; the table its own -->
      {@const cellText = editor.editingTextId ? editor.cellTextOf(editor.editingTextId) : null}
      {#if cellText && editor.editingTextId}
        <TextControls els={[cellText]} ids={[editor.editingTextId]} />
        <ToolbarDivider />
      {/if}
      <TableControls table={first as TableElement} />
    {:else if single && first.type === 'chart'}
      <ChartControls el={first} />
    {:else if single && first.type === 'media'}
      <MediaControls el={first} />
    {:else if single && first.type === 'embed'}
      <EmbedControls el={first} />
    {:else if single && first.type === 'model3d'}
      <Model3dControls el={first} />
    {:else if single && first.type === 'form'}
      <FormControls el={first} />
    {:else if allOf('text')}
      <TextControls els={els as TextElement[]} {ids} />
    {:else if allOf('shape')}
      <ShapeControls els={els as ShapeElement[]} {ids} />
    {:else if allOf('image')}
      <ImageControls els={els as ImageElement[]} {ids} />
    {:else if allOf('line')}
      <LineControls els={els as LineElement[]} {ids} />
    {/if}

    {#if single && first.type === 'group'}
      {@const kept = keepsItsGroup(first.id)}
      <!-- its kind, a layout frame's background, auto layout on or off (Layout frames) -->
      <FrameControls group={first} />
      <button
        type="button"
        data-ungroup
        title={kept
          ? t('A menu or an accordion keeps its group and auto layout')
          : first.autoLayout
            ? t('Fixes the laid-out positions first, so nothing moves')
            : t('Ungroup elements')}
        class="{GHOST_BTN} disabled:hover:bg-transparent"
        disabled={kept}
        onclick={() => editor.ungroupSelection()}
      >
        <Icon icon={Ungroup} size={14} />
        {first.autoLayout ? t('Ungroup (keeps positions)') : t('Ungroup')}
      </button>
    {/if}
    {#if !single}
      <button
        type="button"
        title={t('Group elements')}
        class={GHOST_BTN}
        onclick={() => editor.groupSelection()}
      >
        <Icon icon={Group} size={14} />
        {t('Group')}
      </button>
    {/if}

    <div class="ml-auto flex shrink-0 items-center gap-1.5">
      {#if !els.some((el) => el.type === 'form')}<LinkPopover {els} {ids} />{/if}
      <!-- Format Painter: click paints once, double-click keeps painting (Esc stops) -->
      <span
        class="contents"
        data-format-painter
        ondblclick={() => {
          copyStyleAction()
          ui.painter = 'sticky'
        }}
        role="presentation"
      >
        <IconBtn
          label={t('Format Painter (Ctrl+Shift+C)')}
          active={!!ui.painter}
          onclick={() => {
            if (ui.painter) return void (ui.painter = null)
            copyStyleAction()
            if (editor.copiedStyle) ui.painter = 'once'
          }}
        >
          <Icon icon={Paintbrush} size={15} />
        </IconBtn>
      </span>
      {#if editor.copiedStyle}
        <IconBtn label={t('Paste style (Ctrl+Alt+V)')} onclick={pasteStyleAction}>
          <Icon icon={PaintBucket} size={15} />
        </IconBtn>
      {/if}
      <Popover align="end" width={224}>
        {#snippet trigger(open)}
          <IconBtn label={t('Opacity')} active={open}>
            <Icon icon={Blend} size={15} />
          </IconBtn>
        {/snippet}
        {#snippet children()}
          <div class="p-3">
            <SliderRow
              label={t('Opacity')}
              display="{Math.round(first.opacity * 100)}%"
              value={Math.round(first.opacity * 100)}
              min={0}
              max={100}
              onChange={(v) =>
                editor.updateElements(ids, { opacity: v / 100 }, { transient: true })}
            />
          </div>
        {/snippet}
      </Popover>

      {#if single && preview.offered}
        <!-- a website's auto layout, sizing and breakpoints (loaded when first opened) -->
        <Popover align="end" width={272}>
          {#snippet trigger(open)}
            <button
              type="button"
              data-toolbar-layout
              title={t('Auto layout, sizing and breakpoints')}
              class="{GHOST_BTN} {open ? 'ring-2 ring-brand-300' : ''}"
            >
              {t('Layout')}
            </button>
          {/snippet}
          {#snippet children()}
            {#await import('../responsive/LayoutPanel.svelte') then { default: LayoutPanel }}
              <LayoutPanel el={first} />
            {/await}
          {/snippet}
        </Popover>
      {/if}

      <Popover align="end" width={264}>
        {#snippet trigger(open)}
          <button
            type="button"
            data-toolbar-position
            title={t('Position, alignment & layer order')}
            class="{GHOST_BTN} {open ? 'ring-2 ring-brand-300' : ''}"
          >
            {t('Position')}
          </button>
        {/snippet}
        {#snippet children()}
          <div class="p-3">
            <div class={SECTION}>{single ? t('Align to page') : t('Align')}</div>
            <div class="grid grid-cols-6 gap-1">
              {#each ALIGN_BUTTONS as b (b.op)}
                <IconBtn label={t(b.label)} onclick={() => editor.alignSelection(b.op)}>
                  <Icon icon={b.icon} size={15} />
                </IconBtn>
              {/each}
            </div>

            {#if ids.length >= 3}
              <div class="mt-2 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  title={t('Distribute horizontally')}
                  class={DISTRIBUTE}
                  onclick={() => editor.distributeSelection('h')}
                >
                  <Icon icon={AlignHorizontalDistributeCenter} size={13} />
                  {t('Distribute H')}
                </button>
                <button
                  type="button"
                  title={t('Distribute vertically')}
                  class={DISTRIBUTE}
                  onclick={() => editor.distributeSelection('v')}
                >
                  <Icon icon={AlignVerticalDistributeCenter} size={13} />
                  {t('Distribute V')}
                </button>
              </div>
            {/if}

            <div class="{SECTION} mt-3">{t('Layer order')}</div>
            <div class="flex gap-1">
              {#each ORDER_BUTTONS as b (b.op)}
                <IconBtn label={t(b.label)} onclick={() => editor.reorderElements(ids, b.op)}>
                  <Icon icon={b.icon} size={15} />
                </IconBtn>
              {/each}
            </div>

            {#if single}
              <div class="{SECTION} mt-3">{t('Transform')}</div>
              <div class="grid grid-cols-2 gap-1.5">
                <NumberField
                  label="X"
                  value={shownBox!.x}
                  width={56}
                  onCommit={(v) => setBox(first.id, { x: v })}
                />
                <NumberField
                  label="Y"
                  value={shownBox!.y}
                  width={56}
                  onCommit={(v) => setBox(first.id, { y: v })}
                />
                <NumberField
                  label={t('W')}
                  value={shownBox!.width}
                  min={1}
                  width={56}
                  onCommit={(v) => setBox(first.id, { width: v })}
                />
                <NumberField
                  label={t('H')}
                  value={shownBox!.height}
                  min={1}
                  width={56}
                  onCommit={(v) => setBox(first.id, { height: v })}
                />
                <NumberField
                  label={t('Rotate')}
                  value={first.rotation}
                  min={-360}
                  max={360}
                  suffix="°"
                  width={40}
                  onCommit={(v) => editor.updateElements([first.id], { rotation: v })}
                />
              </div>
            {/if}
          </div>
        {/snippet}
      </Popover>

      <ToolbarDivider />

      <IconBtn label={t('Lock')} onclick={() => editor.updateElements(ids, { locked: true })}>
        <Icon icon={LockOpen} size={15} />
      </IconBtn>
      <IconBtn label={t('Duplicate (Ctrl+D)')} onclick={() => editor.duplicateSelection()}>
        <Icon icon={Copy} size={15} />
      </IconBtn>
      <IconBtn label={t('Delete')} onclick={() => deleteWithUndo(ids)}>
        <Icon icon={Trash2} size={15} />
      </IconBtn>
    </div>
  {/if}
</div>
