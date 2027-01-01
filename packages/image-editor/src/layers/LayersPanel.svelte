<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Layers panel's list for the layer model (docs/spec/image-editor.md, Layer model),
     loaded when a document first has a blend mode, a mask, a group or an adjustment layer:
     groups that fold and indent their layers, a thumbnail a layer and its mask (a click makes
     the mask the paint target, Shift-click turns it off or on, Alt-click shows it alone,
     Ctrl/⌘-click loads it as the selection), a double-click on a name renames the layer and
     elsewhere on an adjustment layer's row opens its dialog again, and Delete mask and Apply
     mask for the active layer's mask; the eye, the lock and a 32 px thumbnail lead each row, and
     a shape layer's row has the shape badge. -->
<script lang="ts">
  import '../late/words'
  import { enqueueLayer } from '../editor/command-queue.svelte'
  import {
    ChevronDown,
    ChevronRight,
    Contrast,
    Eye,
    EyeOff,
    Folder,
    Lock,
    LockOpen,
    Shapes,
  } from '../vendor/lucide/late-icons'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import LayerName from '../LayerName.svelte'
  import { lateText } from '../late/strings.svelte'
  import { pickOf, rowKeys, rowTouch, type Pick } from '../layer-rows'
  import { styled, type Layer } from '../pixels'
  import { layerThumb } from '../thumb'
  import type { ToolContext } from '../tools/context'
  import { editAdjustment } from './adjustment.svelte'
  import {
    applyMask,
    deleteMask,
    depth,
    maskAlone,
    selectionOf,
    setFolded,
    shownLayers,
    showMaskAlone,
    toggleMask,
  } from './model'

  let {
    ctx,
    onSelect,
    onToggle,
  }: {
    ctx: ToolContext
    /** makes a layer active, its pixels or its mask the paint target, or chooses it with others */
    onSelect: (index: number, target: 'pixels' | 'mask', pick?: Pick) => void
    /** the eye or the lock of a row */
    onToggle: (layer: Layer, key: 'visible' | 'locked') => void
  } = $props()
  const doc = $derived(ctx.doc)

  /** the rows top first, without the layers of folded groups */
  const rows = $derived.by(() => {
    void ctx.version
    const layers = doc.layers
    const shown = new Set(shownLayers(layers))
    const { several } = doc
    return (
      layers
        // the fields the rows show, read here: the layers are plain objects
        .map((layer, index) => ({
          layer,
          index,
          chosen: several?.includes(layer) ?? index === doc.active,
          depth: depth(layers, layer),
          visible: layer.visible,
          folded: Boolean(layer.folded),
          mask: layer.mask,
          name: layer.name,
          styled: styled(layer),
          locked: Boolean(layer.locked),
          shape: Boolean(layer.shape),
        }))
        .filter((row) => shown.has(row.layer))
        .reverse()
    )
  })
  const active = $derived.by(() => {
    void ctx.version
    return { index: doc.active, target: doc.target, several: !!doc.several }
  })
  const activeMask = $derived.by(() => {
    void ctx.version
    return Boolean(doc.layers[doc.active]?.mask) && !doc.several
  })

  const mod = (e: MouseEvent) => e.ctrlKey || e.metaKey
  function clickLayer(e: MouseEvent, row: { layer: Layer; index: number }) {
    if (mod(e)) {
      if (!row.layer.kind)
        void enqueueLayer(
          ctx,
          () => ctx.setSelection(selectionOf(row.layer.pixels, true), 'loadSelection'),
          row.layer,
        )
      return
    }
    onSelect(row.index, 'pixels', pickOf(e))
  }
  function clickMask(e: MouseEvent, row: { layer: Layer; index: number }) {
    const mask = row.layer.mask!
    if (mod(e))
      void enqueueLayer(
        ctx,
        () => {
          if (row.layer.mask === mask) ctx.setSelection(selectionOf(mask.pixels), 'loadSelection')
        },
        row.layer,
      )
    else if (e.shiftKey) void enqueueLayer(ctx, (i) => toggleMask(doc, i), row.layer)
    else if (e.altKey) void enqueueLayer(ctx, () => showMaskAlone(doc, row.layer), row.layer)
    else onSelect(row.index, 'mask')
  }

  const thumb = (source: () => Layer['pixels']) => layerThumb(source, () => ctx.version)
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
<ul
  class="pe-full-layers"
  role="grid"
  aria-multiselectable="true"
  aria-label={ctx.t('layers')}
  {@attach rowKeys((index, pick) => onSelect(index, 'pixels', pick))}
  {@attach rowTouch(
    (index, pick) => onSelect(index, 'pixels', pick),
    () => !!doc.several,
  )}
  data-pe-full-layers
>
  {#each rows as row (row.layer.id)}
    {@const layer = row.layer}
    <li
      class:pe-active={row.index === active.index}
      class:pe-chosen={active.several && row.chosen}
      role="row"
      aria-selected={row.chosen}
      style:padding-inline-start="{row.depth * 12}px"
      data-pe-layer={row.index}
      data-pe-layer-kind={layer.kind ?? 'pixels'}
      ondblclick={() => layer.kind === 'adjustment' && void editAdjustment(ctx, layer)}
    >
      <span class="pe-row" role="gridcell">
        <button
          type="button"
          class="pe-eye"
          aria-label={row.visible ? ctx.t('hideLayer') : ctx.t('showLayer')}
          title={row.visible ? ctx.t('hideLayer') : ctx.t('showLayer')}
          onclick={() => onToggle(layer, 'visible')}
          ><Icon icon={row.visible ? Eye : EyeOff} size={14} /></button
        >
        <button
          type="button"
          class="pe-lock"
          aria-pressed={row.locked}
          aria-label={ctx.t(row.locked ? 'unlockLayer' : 'lockLayer')}
          title={ctx.t(row.locked ? 'unlockLayer' : 'lockLayer')}
          onclick={() => onToggle(layer, 'locked')}
          data-pe-lock><Icon icon={row.locked ? Lock : LockOpen} size={14} /></button
        >
        {#if layer.kind === 'group'}
          <button
            type="button"
            class="pe-fold"
            aria-label={ctx.t(row.folded ? 'unfoldGroup' : 'foldGroup')}
            title={ctx.t(row.folded ? 'unfoldGroup' : 'foldGroup')}
            aria-expanded={!row.folded}
            onclick={() => enqueueLayer(ctx, () => setFolded(doc, layer, !row.folded), layer)}
            data-pe-fold
            ><Icon icon={row.folded ? ChevronRight : ChevronDown} size={12} mirrors /></button
          >
        {/if}
        <button
          type="button"
          class="pe-thumb"
          class:pe-target={row.index === active.index && active.target === 'pixels' && row.mask}
          aria-label={ctx.t('layerPixels')}
          title={ctx.t('layerPixels')}
          onclick={(e) => clickLayer(e, row)}
          data-pe-layer-thumb
        >
          {#if layer.kind === 'group'}<Icon
              icon={Folder}
              size={16}
            />{:else if layer.kind === 'adjustment'}<Icon icon={Contrast} size={16} />{:else}<canvas
              {@attach thumb(() => layer.pixels)}
            ></canvas>{/if}
        </button>
        {#if row.mask}
          {@const mask = row.mask}
          <button
            type="button"
            class="pe-thumb pe-mask-thumb"
            class:pe-target={row.index === active.index && active.target === 'mask'}
            class:pe-mask-off={!mask.visible}
            class:pe-mask-alone={maskAlone(doc) === layer}
            aria-label={ctx.t('layerMask')}
            title={ctx.t('maskThumbHint')}
            onclick={(e) => clickMask(e, row)}
            data-pe-mask-thumb><canvas {@attach thumb(() => mask.pixels)}></canvas></button
          >
        {/if}
        <LayerName
          name={row.index === 0 && row.name === 'Background'
            ? ctx.t('background')
            : layer.anim && row.name === 'Frames'
              ? ctx.t('frames')
              : row.name}
          pressed={row.chosen}
          onclick={(e) => onSelect(row.index, 'pixels', pickOf(e))}
          onrename={(name) => enqueueLayer(ctx, (i) => doc.setLayer(i, { name }), layer)}
        />
        {#if row.shape}
          <span
            class="pe-shape-badge"
            role="img"
            aria-label={lateText(ctx.lang ?? 'en', 'shapeLayer')}
            title={lateText(ctx.lang ?? 'en', 'shapeLayer')}
            data-pe-shape-badge><Icon icon={Shapes} size={12} /></span
          >
        {/if}
        {#if row.styled}
          <button
            type="button"
            class="pe-fx"
            aria-label={ctx.t('layerStyle')}
            title={ctx.t('layerStyle')}
            onclick={async () => {
              onSelect(row.index, 'pixels')
              await (await import('./style-dialog.svelte')).openLayerStyle(ctx, layer)
            }}
            data-pe-fx>fx</button
          >
        {/if}
      </span>
    </li>
  {/each}
</ul>
{#if activeMask}
  <div class="pe-mask-actions">
    <button
      type="button"
      class="pe-text-button"
      onclick={() => enqueueLayer(ctx, (i) => deleteMask(doc, i))}
      data-pe-delete-mask>{ctx.t('deleteMask')}</button
    >
    <button
      type="button"
      class="pe-text-button"
      onclick={() => enqueueLayer(ctx, (i) => applyMask(doc, i))}
      data-pe-apply-mask>{ctx.t('applyMask')}</button
    >
  </div>
{/if}

<style>
  .pe-full-layers {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  li {
    display: flex;
    align-items: center;
    gap: 2px;
    border-radius: var(--radius-6, 6px);
  }
  li.pe-active {
    background: var(--bg-selected);
  }
  .pe-full-layers :global(.pe-layer-name) {
    flex: 1;
    min-width: 0;
    justify-content: flex-start;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* its type and colour are the Layer style button's (editor/LayersColumn.svelte) */
  .pe-fx {
    flex: none;
    padding: 0 4px;
    cursor: pointer;
  }
  .pe-shape-badge {
    flex: none;
    display: inline-flex;
    color: var(--text-secondary);
  }
  .pe-fold {
    min-width: 16px;
    padding: 0;
  }
  .pe-thumb.pe-target {
    outline: 2px solid var(--accent, var(--color-btn-primary));
    outline-offset: -1px;
  }
  .pe-mask-off {
    opacity: var(--disabled-opacity, 0.5);
  }
  .pe-mask-alone {
    border-color: var(--layer-thumb-border);
    border-style: dashed;
  }
  .pe-mask-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
</style>
