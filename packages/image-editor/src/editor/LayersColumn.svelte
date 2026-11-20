<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ArrowDown, ArrowUp, Contrast, Copy, Eye, EyeOff, Film, ImagePlus, Merge, Plus, RectangleCircle, Sparkles, Trash2 } from '../vendor/lucide/icons'
  import Icon from '../Icon.svelte'
  import LayerName from '../LayerName.svelte'
  import type { Key } from '../i18n'
  import { BLEND_MODES, type BlendMode } from '../pixels'
  import { addPicture, newLayer } from './actions'
  import { layersModel, selectLayer } from './commands'
  import { adjustmentMenu } from './popups'
  import { layerSelection } from './select'
  import type { EditorState } from './state.svelte'

  /** the Layers column and the packs' panels (docs/spec/image-editor.md, Layers) */
  let { ed, id, hasOpenPicture }: { ed: EditorState; id: string; hasOpenPicture: boolean } = $props()

  /** Animation: Make animation on a picture that is not one (src/animation/, loaded now), else shows or hides the frame strip */
  async function animation() {
    if (ed.animated) ed.framesClosed = !ed.framesClosed
    else (await ed.loadAnimation()).make()
  }
</script>

<aside class="pe-layers" class:pe-sheet-open={ed.layersOpen} aria-label={ed.t('layers')} {id}>
  <h3>{ed.t('layers')}</h3>
  {#if ed.LayersPanel && ed.advanced}
    <ed.LayersPanel ctx={ed.ctx} onSelect={(index, target) => selectLayer(ed, index, target)} />
  {:else}
  <ul>
    {#each ed.layersTopFirst as { layer, index } (layer.id)}
      <li class:pe-active={index === ed.active} data-pe-layer={index}>
        <button
          type="button"
          class="pe-eye"
          aria-label={layer.visible ? ed.t('hideLayer') : ed.t('showLayer')}
          title={layer.visible ? ed.t('hideLayer') : ed.t('showLayer')}
          onclick={() => ed.doc.setLayer(index, { visible: !layer.visible })}
          ><Icon icon={layer.visible ? Eye : EyeOff} size={14} /></button
        >
        <LayerName
          name={index === 0 && layer.name === 'Background' ? ed.t('background') : layer.name}
          pressed={index === ed.active}
          onclick={(e) => (e.ctrlKey || e.metaKey ? layerSelection(ed, index) : selectLayer(ed, index))}
          onrename={(name) => ed.doc.setLayer(index, { name })}
        />
      </li>
    {/each}
  </ul>
  {/if}
  <label class="pe-layer-opacity"
    >{ed.t('blendMode')}
    <select
      value={ed.activeLayer.blend ?? (ed.activeLayer.group ? 'passThrough' : 'normal')}
      onchange={async (e) => {
        const value = (e.currentTarget as HTMLSelectElement).value as BlendMode | 'passThrough'
        ;(await layersModel(ed)).setBlend(ed.doc, ed.doc.active, value)
      }}
      data-pe-blend
    >
      {#if ed.activeLayer.group}<option value="passThrough">{ed.t('blendPassThrough')}</option>{/if}
      {#each BLEND_MODES as blendMode (blendMode)}
        <option value={blendMode}>{ed.t(`blend${blendMode[0]!.toUpperCase()}${blendMode.slice(1)}` as Key)}</option>
      {/each}
    </select></label
  >
  <label class="pe-layer-opacity"
    >{ed.t('opacity')}
    <input
      type="range"
      min="0"
      max="100"
      value={ed.activeOpacity}
      onchange={(e) => ed.doc.setLayer(ed.doc.active, { opacity: Number((e.currentTarget as HTMLInputElement).value) / 100 })}
    /></label
  >
  <div class="pe-layer-actions">
    <button type="button" aria-label={ed.t('newLayer')} title={`${ed.t('newLayer')} (${ed.keyHint('newLayer')})`} onclick={() => newLayer(ed)} data-pe-new-layer data-command="image.layers.new"><Icon icon={Plus} size={14} /></button>
    {#if hasOpenPicture}
      <button type="button" aria-label={ed.t('addPicture')} title={ed.t('addPicture')} onclick={() => addPicture(ed)} data-command="image.layers.add-picture"><Icon icon={ImagePlus} size={14} /></button>
    {/if}
    <button type="button" aria-label={ed.t('duplicateLayer')} title={ed.t('duplicateLayer')} onclick={() => ed.doc.duplicateLayer()} data-command="image.layers.duplicate"><Icon icon={Copy} size={14} /></button>
    <button type="button" aria-label={ed.t('moveUp')} title={ed.t('moveUp')} onclick={() => ed.doc.moveLayer(ed.doc.active, ed.doc.active + 1)} data-command="image.layers.move-up"><Icon icon={ArrowUp} size={14} /></button>
    <button type="button" aria-label={ed.t('moveDown')} title={ed.t('moveDown')} onclick={() => ed.doc.moveLayer(ed.doc.active, ed.doc.active - 1)} data-command="image.layers.move-down"><Icon icon={ArrowDown} size={14} /></button>
    <button type="button" aria-label={ed.t('mergeDown')} title={`${ed.t('mergeDown')} (${ed.keyHint('mergeDown')})`} onclick={() => ed.doc.mergeDown()} disabled={ed.active < 1} data-command="image.layers.merge-down"><Icon icon={Merge} size={14} /></button>
    <button type="button" aria-label={ed.t('addMask')} title={ed.t('addMask')} onclick={async () => (await layersModel(ed)).addMask(ed.doc)} disabled={ed.activeLayer.mask} data-pe-add-mask data-command="image.layers.mask"><Icon icon={RectangleCircle} size={14} /></button>
    <button type="button" aria-label={ed.t('layerStyle')} title={`${ed.t('layerStyle')}…`} onclick={async () => (await import('../layers/style-dialog.svelte')).openLayerStyle(ed.ctx)} disabled={ed.activeLayer.group || ed.activeLayer.adjustment} data-pe-layer-style data-command="image.layers.style"><Icon icon={Sparkles} size={14} /></button>
    <button type="button" aria-label={ed.t('newAdjustmentLayer')} title={ed.t('newAdjustmentLayer')} aria-haspopup="menu" aria-expanded={ed.menu?.id === 'adjustment'} onclick={(e) => void adjustmentMenu(ed, e.currentTarget)} data-pe-new-adjustment data-command="image.layers.adjustment"><Icon icon={Contrast} size={14} /></button>
    <button type="button" aria-label={ed.t('animation')} title={ed.animated ? ed.t('animation') : ed.t('makeAnimation')} aria-pressed={ed.animated ? !ed.framesClosed : undefined} onclick={() => void animation()} data-command="image.layers.animation"><Icon icon={Film} size={14} /></button>
    <button type="button" aria-label={ed.t('deleteLayer')} title={ed.t('deleteLayer')} onclick={() => ed.doc.removeLayer()} disabled={ed.layersTopFirst.length < 2} data-command="image.layers.delete"><Icon icon={Trash2} size={14} /></button>
  </div>
  {#each ed.panels as panel (panel.id)}
    <section class="pe-panel" data-pe-panel={panel.id}>
      <h3>{ed.t(panel.name)}</h3>
      <panel.component ctx={ed.ctx} />
    </section>
  {/each}
</aside>

<style>
  .pe-layers {
    flex: none;
    width: 200px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px;
    border-inline-start: 1px solid var(--border);
    background: var(--surface-subtle);
    overflow: auto;
  }
  .pe-panel {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
    padding-top: 8px;
    border-top: 1px solid var(--border);
  }
  h3 {
    margin: 0;
    font-size: 12px;
    font-weight: 700;
    color: var(--color-text-secondary);
  }
  ul {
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
    border-radius: var(--radius-6, 6px);
  }
  li.pe-active {
    background: var(--bg-selected);
  }
  .pe-layers :global(.pe-layer-name) {
    flex: 1;
    justify-content: flex-start;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .pe-layer-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
  }
  .pe-layer-actions button[aria-pressed='true'] {
    background: var(--bg-selected);
  }
  .pe-layer-opacity input {
    flex: 1;
    min-width: 0;
  }
  /* on a phone the column is a sheet over the canvas, opened from the status bar */
  @media (max-width: 640px) {
    .pe-layers {
      display: none;
    }
    .pe-layers.pe-sheet-open {
      display: flex;
      position: absolute;
      inset-block: 0;
      inset-inline-end: 0;
      z-index: 5;
      width: min(280px, 85%);
      box-shadow: var(--shadow-menu);
    }
  }
</style>
