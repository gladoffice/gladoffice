<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Layers panel's list for the layer model (docs/spec/image-editor.md, Layer model),
     loaded when a document first has a blend mode, a mask, a group or an adjustment layer:
     groups that fold and indent their layers, a thumbnail a layer and its mask (a click makes
     the mask the paint target, Shift-click turns it off or on, Alt-click shows it alone,
     Ctrl/⌘-click loads it as the selection), a double-click on a name renames the layer and
     elsewhere on an adjustment layer's row opens its dialog again, and Delete mask and Apply
     mask for the active layer's mask. -->
<script lang="ts" module>
  import type { Pixels } from '../pixels'

  /** a small picture of `p` (nearest pixels), at most `size` px a side, drawn into `canvas` (also the frame strip's) */
  export function drawThumb(canvas: HTMLCanvasElement, p: Pixels, size = 24): void {
    const c = canvas.getContext('2d')
    if (!c || !p.width) return
    const k = Math.max(p.width, p.height) / size
    const w = Math.max(1, Math.round(p.width / k))
    const h = Math.max(1, Math.round(p.height / k))
    canvas.width = w
    canvas.height = h
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const from = (Math.min(p.height - 1, Math.floor((y + 0.5) * k)) * p.width + Math.min(p.width - 1, Math.floor((x + 0.5) * k))) * 4
        data.set(p.data.subarray(from, from + 4), (y * w + x) * 4)
      }
    c.putImageData(new ImageData(data, w, h), 0, 0)
  }
</script>

<script lang="ts">
  import { Contrast, Eye, EyeOff } from '../vendor/lucide/icons'
  import { ChevronDown, ChevronRight, Folder } from '../vendor/lucide/panel-icons'
  import Icon from '../Icon.svelte'
  import LayerName from '../LayerName.svelte'
  import { styled, type Layer } from '../pixels'
  import type { ToolContext } from '../tools/context'
  import { editAdjustment } from './adjustment.svelte'
  import { applyMask, deleteMask, depth, maskAlone, selectionOf, setFolded, showMaskAlone, toggleMask } from './model'

  let {
    ctx,
    onSelect,
  }: {
    ctx: ToolContext
    /** makes a layer active, its pixels or its mask the paint target */
    onSelect: (index: number, target: 'pixels' | 'mask') => void
  } = $props()
  const doc = $derived(ctx.doc)

  /** the rows top first, without the layers of folded groups */
  const rows = $derived.by(() => {
    void ctx.version
    const layers = doc.layers
    const folded = new Set(layers.filter((l) => l.kind === 'group' && l.folded).map((l) => l.id))
    const hidden = (l: Layer): boolean => {
      for (let at = l.parent; at !== undefined; at = layers.find((g) => g.id === at)?.parent) if (folded.has(at)) return true
      return false
    }
    return layers
      // the fields the rows show, read here: the layers are plain objects
      .map((layer, index) => ({
        layer,
        index,
        depth: depth(layers, layer),
        visible: layer.visible,
        folded: Boolean(layer.folded),
        mask: layer.mask,
        name: layer.name,
        styled: styled(layer),
      }))
      .filter((row) => !hidden(row.layer))
      .reverse()
  })
  const active = $derived.by(() => {
    void ctx.version
    return { index: doc.active, target: doc.target }
  })
  const activeMask = $derived.by(() => {
    void ctx.version
    return Boolean(doc.layers[doc.active]?.mask)
  })

  const mod = (e: MouseEvent) => e.ctrlKey || e.metaKey
  function clickLayer(e: MouseEvent, row: { layer: Layer; index: number }) {
    if (mod(e)) {
      if (!row.layer.kind) ctx.setSelection(selectionOf(row.layer.pixels, true))
      return
    }
    onSelect(row.index, 'pixels')
  }
  function clickMask(e: MouseEvent, row: { layer: Layer; index: number }) {
    const mask = row.layer.mask!
    if (mod(e)) ctx.setSelection(selectionOf(mask.pixels))
    else if (e.shiftKey) toggleMask(doc, row.index)
    else if (e.altKey) showMaskAlone(doc, row.layer)
    else onSelect(row.index, 'mask')
  }

  /** draws a small picture of `pixels` (nearest pixels) into the canvas */
  function thumb(canvas: HTMLCanvasElement, source: () => Pixels) {
    const paint = () => drawThumb(canvas, source())
    $effect(() => {
      void ctx.version
      paint()
    })
  }
</script>

<ul class="pe-full-layers" data-pe-full-layers>
  {#each rows as row (row.layer.id)}
    {@const layer = row.layer}
    <li
      class:pe-active={row.index === active.index}
      style:padding-inline-start="{row.depth * 12}px"
      data-pe-layer={row.index}
      data-pe-layer-kind={layer.kind ?? 'pixels'}
      ondblclick={() => layer.kind === 'adjustment' && void editAdjustment(ctx, layer)}
    >
      <button
        type="button"
        class="pe-eye"
        aria-label={row.visible ? ctx.t('hideLayer') : ctx.t('showLayer')}
        title={row.visible ? ctx.t('hideLayer') : ctx.t('showLayer')}
        onclick={() => doc.setLayer(row.index, { visible: !row.visible })}><Icon icon={row.visible ? Eye : EyeOff} size={14} /></button
      >
      {#if layer.kind === 'group'}
        <button
          type="button"
          class="pe-fold"
          aria-label={ctx.t(row.folded ? 'unfoldGroup' : 'foldGroup')}
          title={ctx.t(row.folded ? 'unfoldGroup' : 'foldGroup')}
          aria-expanded={!row.folded}
          onclick={() => setFolded(doc, layer, !row.folded)}
          data-pe-fold><Icon icon={row.folded ? ChevronRight : ChevronDown} size={12} /></button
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
        {#if layer.kind === 'group'}<Icon icon={Folder} size={16} />{:else if layer.kind === 'adjustment'}<Icon
            icon={Contrast}
            size={16}
          />{:else}<canvas use:thumb={() => layer.pixels}></canvas>{/if}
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
          data-pe-mask-thumb><canvas use:thumb={() => mask.pixels}></canvas></button
        >
      {/if}
      <LayerName
        name={row.index === 0 && row.name === 'Background' ? ctx.t('background') : layer.anim && row.name === 'Frames' ? ctx.t('frames') : row.name}
        pressed={row.index === active.index}
        onclick={(e) => clickLayer(e, row)}
        onrename={(name) => doc.setLayer(row.index, { name })}
      />
      {#if row.styled}
        <button
          type="button"
          class="pe-fx"
          aria-label={ctx.t('layerStyle')}
          title={ctx.t('layerStyle')}
          onclick={async () => {
            onSelect(row.index, 'pixels')
            await (await import('./style-dialog.svelte')).openLayerStyle(ctx)
          }}
          data-pe-fx>fx</button
        >
      {/if}
    </li>
  {/each}
</ul>
{#if activeMask}
  <div class="pe-mask-actions">
    <button type="button" class="pe-text-button" onclick={() => deleteMask(doc)} data-pe-delete-mask>{ctx.t('deleteMask')}</button>
    <button type="button" class="pe-text-button" onclick={() => applyMask(doc)} data-pe-apply-mask>{ctx.t('applyMask')}</button>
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
  .pe-fx {
    flex: none;
    padding: 0 4px;
    font-size: 11px;
    font-style: italic;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .pe-fold {
    min-width: 16px;
    padding: 0;
  }
  .pe-thumb {
    flex: none;
    width: 30px;
    padding: 0;
    border: 1px solid var(--border);
  }
  .pe-thumb canvas {
    max-width: 24px;
    max-height: 24px;
  }
  .pe-thumb.pe-target {
    outline: 2px solid var(--accent, var(--color-btn-primary));
    outline-offset: -1px;
  }
  .pe-mask-off {
    opacity: var(--disabled-opacity, 0.5);
  }
  .pe-mask-alone {
    border-color: var(--border-strong);
    border-style: dashed;
  }
  .pe-mask-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
</style>
