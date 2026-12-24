<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import {
    AlignHorizontalDistributeCenter,
    AlignVerticalDistributeCenter,
    Blend,
    ChevronDown,
    ChevronsDown,
    ChevronsUp,
    ChevronUp,
    Copy,
    Group,
    Hexagon,
    Lock,
    LockOpen,
    PaintBucket,
    Paintbrush,
    Trash2,
    Ungroup,
  } from 'lucide'
  import { editor, type ReorderOp } from '../../store/editorStore.svelte'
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
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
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
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
  import MediaControls from './MediaControls.svelte'
  import EmbedControls from './EmbedControls.svelte'
  import Model3dControls from '../../model3d/Model3dControls.svelte'
  import FormControls from './FormControls.svelte'
  import TextControls from './TextControls.svelte'
  import ResultControls from './ResultControls.svelte'
  import SmartArtControls from './SmartArtControls.svelte'
  import { diagramOf } from '../../smartart/edit'
  import { isResult } from '../../calc/model'
  import { assetGroupOf } from '../../utils/assetGroup'
  import { GHOST_BTN } from './shared'
  import { ALIGN_BUTTONS } from './align-buttons'
  import { preview } from '../responsive/preview.svelte'
  import { keepsItsGroup, writeLayout } from '../responsive/actions'
  import FrameControls from '../responsive/FrameControls.svelte'
  import { effectiveElement } from '../../layout/breakpoints'
  import { resolveKind } from '../../export/html/kind'
  import { parseBoxLength } from '../../utils/fontSteps'

  /**
   * Context-sensitive properties bar under the TopBar. Shows page controls with
   * nothing selected, otherwise the controls common to the selected element
   * type(s) plus the shared arrange/opacity/lock/duplicate/delete cluster.
   */
  const els = $derived(editor.selectedElements)
  const ids = $derived(els.map((e) => e.id))
  const first = $derived(els[0])
  const single = $derived(els.length === 1)
  // a deck's X, Y, W, H say px beside its pt text; other kinds are px only (owner, 2026-12-07)
  const boxUnit = $derived(resolveKind(editor.doc) === 'deck' ? 'px' : undefined)
  const parseBox = (text: string) => parseBoxLength(text, boxUnit === 'px')
  const canFormat = $derived(!els.some((el) => el.type === 'unknown'))
  const allOf = (type: string) => els.every((e) => e.type === type)
  /** a native SVG asset the selection is in: its swatches (svg-asset-library.md, 11) */
  const asset = $derived(single && first ? assetGroupOf(editor.page.elements, first.id) : null)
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

  const ORDER_BUTTONS: { op: ReorderOp; label: string; icon: typeof Copy }[] = [
    { op: 'front', label: 'Bring to front', icon: ChevronsUp },
    { op: 'forward', label: 'Bring forward', icon: ChevronUp },
    { op: 'backward', label: 'Send backward', icon: ChevronDown },
    { op: 'back', label: 'Send to back', icon: ChevronsDown },
  ]

  const SECTION = 'section'
  const DISTRIBUTE = 'distribute'
</script>

<div class="artboard-scroll context-toolbar" role="group" aria-label={t('Toolbar')}>
  {#if !first}
    <PageControls />
  {:else if els.some((e) => e.locked)}
    <!-- locked elements expose only the unlock affordance -->
    <span class="locked">{t('Locked — unlock to edit')}</span>
    <div class="unlock">
      <IconBtn
        label={t('Unlock')}
        data-command="toolbar.context.Unlock"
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
      <!-- loaded when a chart is first selected (lazy-parts.ts) -->
      <LazyPart part={lazyParts.chartControls} el={first} />
    {:else if single && first.type === 'media'}
      <MediaControls el={first} />
    {:else if single && first.type === 'embed'}
      <EmbedControls el={first} />
    {:else if single && first.type === 'model3d'}
      <Model3dControls el={first} />
    {:else if single && first.type === 'form'}
      <FormControls el={first} />
    {:else if allOf('text')}
      {#if single && isResult(first)}
        <!-- a calculated result: its formula, then the text toolbar (presentation.md) -->
        <ResultControls el={first} />
      {/if}
      <TextControls els={els as TextElement[]} {ids} />
    {:else if allOf('shape')}
      <ShapeControls els={els as ShapeElement[]} {ids} />
    {:else if allOf('image')}
      <ImageControls els={els as ImageElement[]} {ids} />
    {:else if allOf('line')}
      <LineControls els={els as LineElement[]} {ids} />
    {/if}

    {#if single && diagramOf(editor.page.elements, first.id)}
      <SmartArtControls id={first.id} />
      <ToolbarDivider />
    {/if}
    {#if asset}
      <!-- loaded on use, with the SVG assets source's module (svg-asset-library.md, 11) -->
      {#await import('../../media/svgAssets') then { AssetSwatches }}
        <AssetSwatches group={asset} />
      {/await}
    {/if}
    {#if single && first.type === 'group'}
      {@const kept = keepsItsGroup(first.id)}
      {#if first.map}<LazyPart part={lazyParts.mapControls} el={first} />{/if}
      <!-- its kind, a layout frame's background, auto layout on or off (Layout frames) -->
      <FrameControls group={first} />
      <button
        type="button"
        data-ungroup
        data-command="toolbar.context.Ungroup"
        title={kept
          ? t('A menu or an accordion keeps its group and auto layout')
          : first.autoLayout
            ? t('Fixes the laid-out positions first, so nothing moves')
            : t('Ungroup elements')}
        class="{GHOST_BTN} ungroup"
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
        data-command="toolbar.context.Group"
        class={GHOST_BTN}
        onclick={() => editor.groupSelection()}
      >
        <Icon icon={Group} size={14} />
        {t('Group')}
      </button>
    {/if}

    {#if single && first.type === 'lightfield'}
      {#await import('../../lightfield/LightFieldControls.svelte') then c}
        <c.default el={first} />
      {/await}
    {/if}
    {#if single && first.type === 'code'}
      {#await import('../../code/CodeControls.svelte') then c}
        <c.default el={first} />
      {/await}
    {/if}
    <div class="actions">
      {#if canFormat}
        {#if !els.some((el) => el.type === 'form')}<LinkPopover {els} {ids} />{/if}
        <!-- Format Painter: click paints once, double-click keeps painting (Esc stops) -->
        <span
          class="painter"
          data-format-painter
          ondblclick={() => {
            copyStyleAction()
            ui.painter = 'sticky'
          }}
          role="presentation"
        >
          <IconBtn
            label={t('Format Painter (⇧⌘C)')}
            data-command="toolbar.context.Format Painter"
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
          <IconBtn
            label={t('Paste style (⌥⌘V)')}
            data-command="toolbar.context.Paste style (Ctrl+Alt+V)"
            onclick={pasteStyleAction}
          >
            <Icon icon={PaintBucket} size={15} />
          </IconBtn>
        {/if}
      {/if}
      <Popover align="end" width={224}>
        {#snippet trigger(open)}
          <IconBtn label={t('Opacity')} active={open} data-command="toolbar.context.Opacity">
            <Icon icon={Blend} size={15} />
          </IconBtn>
        {/snippet}
        {#snippet children()}
          <div class="panel">
            <SliderRow
              label={t('Opacity')}
              command="toolbar.context.Opacity"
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

      {#if single && canFormat && preview.offered}
        <!-- a website's auto layout, sizing and breakpoints (loaded when first opened) -->
        <Popover align="end" width={272}>
          {#snippet trigger(open)}
            <button
              type="button"
              data-toolbar-layout
              data-command="toolbar.context.Layout"
              title={t('Auto layout, sizing and breakpoints')}
              class="{GHOST_BTN} {open ? 'open' : ''}"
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
            data-command="toolbar.context.Position"
            title={t('Position, alignment & layer order')}
            class="{GHOST_BTN} {open ? 'open' : ''}"
          >
            {t('Position')}
          </button>
        {/snippet}
        {#snippet children()}
          <div class="panel">
            <div class={SECTION}>{single ? t('Align to page') : t('Align')}</div>
            <div class="align-grid">
              {#each ALIGN_BUTTONS as b (b.op)}
                <IconBtn
                  label={t(b.label)}
                  data-command="toolbar.context.{b.label}"
                  onclick={() => editor.alignSelection(b.op)}
                >
                  <Icon icon={b.icon} size={15} />
                </IconBtn>
              {/each}
            </div>

            {#if ids.length >= 2}
              <div class="distribute-grid">
                {#if ids.length >= 3}
                  <button
                    type="button"
                    title={t('Distribute horizontally')}
                    data-command="toolbar.context.Distribute H"
                    class={DISTRIBUTE}
                    onclick={() => editor.distributeSelection('h')}
                  >
                    <Icon icon={AlignHorizontalDistributeCenter} size={13} />
                    {t('Distribute H')}
                  </button>
                  <button
                    type="button"
                    title={t('Distribute vertically')}
                    data-command="toolbar.context.Distribute V"
                    class={DISTRIBUTE}
                    onclick={() => editor.distributeSelection('v')}
                  >
                    <Icon icon={AlignVerticalDistributeCenter} size={13} />
                    {t('Distribute V')}
                  </button>
                {/if}
                <button
                  type="button"
                  title={t('Arrange as hexagons in interlocking rows')}
                  data-command="toolbar.context.Honeycomb"
                  class="{DISTRIBUTE} hive"
                  onclick={() => editor.honeycombSelection()}
                >
                  <Icon icon={Hexagon} size={13} />
                  {t('Honeycomb')}
                </button>
              </div>
            {/if}

            <div class="{SECTION} spaced">{t('Layer order')}</div>
            <div class="order">
              {#each ORDER_BUTTONS as b (b.op)}
                <IconBtn
                  label={t(b.label)}
                  data-command="toolbar.context.{b.label}"
                  onclick={() => editor.reorderElements(ids, b.op)}
                >
                  <Icon icon={b.icon} size={15} />
                </IconBtn>
              {/each}
            </div>

            {#if single}
              <div class="{SECTION} spaced">{t('Transform')}</div>
              <div class="transform-grid">
                <NumberField
                  label="X"
                  value={shownBox!.x}
                  unit={boxUnit}
                  parse={parseBox}
                  width={48}
                  onCommit={(v) => setBox(first.id, { x: v })}
                />
                <NumberField
                  label="Y"
                  value={shownBox!.y}
                  unit={boxUnit}
                  parse={parseBox}
                  width={48}
                  onCommit={(v) => setBox(first.id, { y: v })}
                />
                <NumberField
                  label={t('W')}
                  command="toolbar.context.W"
                  value={shownBox!.width}
                  min={1}
                  unit={boxUnit}
                  parse={parseBox}
                  width={48}
                  onCommit={(v) => setBox(first.id, { width: v })}
                />
                <NumberField
                  label={t('H')}
                  command="toolbar.context.H"
                  value={shownBox!.height}
                  min={1}
                  unit={boxUnit}
                  parse={parseBox}
                  width={48}
                  onCommit={(v) => setBox(first.id, { height: v })}
                />
                <NumberField
                  label={t('Rotate')}
                  command="toolbar.context.Rotate"
                  value={first.rotation}
                  min={-360}
                  max={360}
                  unit="°"
                  width={32}
                  onCommit={(v) => editor.updateElements([first.id], { rotation: v })}
                />
              </div>
            {/if}
          </div>
        {/snippet}
      </Popover>

      <ToolbarDivider />

      <IconBtn
        label={t('Lock')}
        data-command="toolbar.context.Lock"
        onclick={() => editor.updateElements(ids, { locked: true })}
      >
        <Icon icon={LockOpen} size={15} />
      </IconBtn>
      <IconBtn
        label={t('Duplicate (⌘D)')}
        data-command="toolbar.context.Duplicate"
        onclick={() => editor.duplicateSelection()}
      >
        <Icon icon={Copy} size={15} />
      </IconBtn>
      <IconBtn
        label={t('Delete')}
        data-command="toolbar.context.Delete"
        onclick={() => deleteWithUndo(ids)}
      >
        <Icon icon={Trash2} size={15} />
      </IconBtn>
    </div>
  {/if}
</div>

<style>
  .context-toolbar {
    display: flex;
    height: 3rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
    overflow-x: auto;
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-surface);
    padding-inline: 0.75rem;
  }

  .locked {
    flex-shrink: 0;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-400);
  }

  .unlock {
    margin-left: auto;
  }

  @media (hover: hover) {
    .ungroup:disabled:hover {
      background-color: transparent;
    }
  }

  .actions {
    margin-left: auto;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.375rem;
  }

  .painter {
    display: contents;
  }

  .panel {
    padding: 0.75rem;
  }

  .open {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .align-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 0.25rem;
  }

  .distribute-grid {
    margin-top: 0.5rem;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .hive {
    grid-column: 1 / -1;
  }

  .spaced {
    margin-top: 0.75rem;
  }

  .order {
    display: flex;
    gap: 0.25rem;
  }

  .transform-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .section {
    margin-bottom: 0.375rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .distribute {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .distribute:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
