<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '../late/words'
  import { tick } from 'svelte'
  import SliderField from './SliderFieldLazy.svelte'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import {
    ArrowDown,
    ArrowUp,
    Contrast,
    Copy,
    Eye,
    EyeOff,
    Film,
    ImagePlus,
    Lock,
    LockOpen,
    Merge,
    Plus,
    RectangleCircle,
    Trash2,
  } from '../vendor/lucide/late-icons'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import LayerName from '../LayerName.svelte'
  import type { Key } from '../i18n'
  import { BLEND_MODES, type BlendMode, type Layer, type Pixels } from '../pixels'
  import { addPicture, newLayer } from './actions'
  import { pickOf, rowKeys, rowTouch, type Pick } from '../layer-rows'
  import { enqueueLayer, enqueueLayers } from './command-queue.svelte'
  import { layersModel, selectLayer, setOpacity } from './commands'
  import { alphaMask } from '../selection-shapes'
  import { setSelection } from './select'
  import type { EditorState } from './state.svelte'

  /** the Layers column and the packs' panels (docs/spec/image-editor.md, Layers) */
  let { ed, id, hasOpenPicture }: { ed: EditorState; id: string; hasOpenPicture: boolean } =
    $props()

  /** a row chosen alone, or with the others (Layer model › Several layers) */
  function choose(index: number, target: 'pixels' | 'mask' = 'pixels', pick?: Pick) {
    if (!pick) return selectLayer(ed, index, target)
    const layer = ed.doc.layers[index]!
    void import('../layers/several').then((m) =>
      selectLayer(ed, ed.doc.layers.indexOf(layer), 'pixels', m[pick]),
    )
  }
  const groups = $derived.by(() => {
    void ed.version
    return (ed.several ?? [ed.doc.layers[ed.active]]).every((l) => l?.kind === 'group')
  })
  /** the eye or the lock of a row: of all the chosen ones on one of them */
  const toggleRow = (layer: Layer, key: 'visible' | 'locked') =>
    enqueueLayers(
      ed.ctx,
      (i) => ed.doc.setLayer(i, { [key]: !layer[key] }),
      (m, layers) => m.setLayers(ed.doc, layers, { [key]: !layer[key] }),
      layer,
    )

  /** Ctrl/⌘-click on a layer's thumbnail in the simple list: its alpha as the selection */
  function layerSelection(index: number) {
    const { doc } = ed
    const layer = doc.layers[index]
    if (!layer || layer.kind) return
    return ed.enqueue(() => {
      if (!doc.layers.includes(layer)) return
      setSelection(ed, alphaMask(layer.pixels), true, 'loadSelection')
    })
  }

  /** the New adjustment layer menu, its adjustments loaded with it */
  async function adjustmentMenu(button: HTMLElement) {
    if (ed.menu?.id === 'adjustment') return void (ed.menu = null)
    ed.adjustments = (await import('../adjust/registry')).ADJUSTMENTS
    const r = button.getBoundingClientRect()
    ed.flyout = null
    ed.barMenu = null
    ed.menu = { id: 'adjustment', x: r.left, y: r.bottom + 2 }
  }

  /** Animation: Make animation on a picture that is not one (src/animation/, loaded now), else shows or hides the frame strip */
  async function animation() {
    if (ed.animated) ed.framesClosed = !ed.framesClosed
    else await ed.enqueue(async () => (await ed.loadAnimation()).make())
  }

  async function addMask({ currentTarget }: { currentTarget: HTMLButtonElement }) {
    const focused = document.activeElement === currentTarget
    await enqueueLayer(ed.ctx, async (i) => (await layersModel(ed)).addMask(ed.doc, i))
    await tick()
    // a layer has one mask, so the button is off now and would drop the focus
    if (focused && currentTarget.disabled)
      currentTarget.parentElement
        ?.querySelector<HTMLElement>('[data-pe-add-mask] ~ button:not(:disabled)')
        ?.focus()
  }

  /** a row's thumbnail, drawn by `../thumb` (fetched after the first open, Budgets), again when the picture changes */
  const thumbCode = import('../thumb')
  // fetched right after the first open, which its chunk would put over its cap (Budgets)
  const focusCode = import('@gladoffice/ui/keep-focus')
  const kept = (column: HTMLElement) => {
    const off = focusCode.then(({ keepFocus }) => keepFocus(column))
    return () => void off.then((stop) => stop())
  }
  const thumb = (pixels: () => Pixels) => (canvas: HTMLCanvasElement) => {
    void ed.version
    const p = pixels()
    void thumbCode.then(({ drawThumb }) => drawThumb(canvas, p))
  }
</script>

<aside
  class="pe-layers"
  class:pe-sheet-open={ed.layersOpen}
  aria-label={ed.t('layers')}
  {id}
  {@attach kept}
>
  <h3>{ed.t('layers')}</h3>
  <!-- the header: the blend mode (named, not labelled) on its own row, the opacity below -->
  <div class="pe-layers-head" data-pe-layers-head>
    <LazySelect
      class="pe-blend"
      aria-label={ed.t('blendMode')}
      title={ed.t('blendMode')}
      value={ed.activeLayer.blend ?? (groups ? 'passThrough' : 'normal')}
      disabled={ed.activeLayer.locked && !ed.several}
      options={[
        ...(groups ? [{ value: 'passThrough', label: ed.t('blendPassThrough') }] : []),
        ...BLEND_MODES.map((blendMode) => ({
          value: blendMode,
          label: ed.t(`blend${blendMode[0]!.toUpperCase()}${blendMode.slice(1)}` as Key),
        })),
      ]}
      onchange={async (e) => {
        const value = e.currentTarget.value as BlendMode | 'passThrough'
        await enqueueLayers(
          ed.ctx,
          async (i) => (await layersModel(ed)).setBlend(ed.doc, i, value),
          (m, layers) => m.setLayers(ed.doc, layers, { blend: value }),
        )
      }}
      data-pe-blend
    />
    <!-- one undo step a typed value or a drag (onchange), none a pixel of the drag -->
    <SliderField
      class="pe-layer-opacity"
      label={ed.t('opacity')}
      min={0}
      max={100}
      unit="%"
      value={ed.activeOpacity}
      disabled={ed.activeLayer.locked && !ed.several}
      onchange={(value) => setOpacity(ed, value)}
      fieldAttrs={{ 'data-pe-opacity-field': '' }}
      sliderAttrs={{ 'data-pe-opacity-slider': '' }}
    />
  </div>
  {#if ed.LayersPanel && ed.advanced}
    <ed.LayersPanel ctx={ed.ctx} onSelect={choose} onToggle={toggleRow} />
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
    <ul
      role="grid"
      aria-multiselectable="true"
      aria-label={ed.t('layers')}
      {@attach rowKeys((index, pick) => choose(index, 'pixels', pick))}
      {@attach rowTouch(
        (index, pick) => choose(index, 'pixels', pick),
        () => !!ed.doc.several,
      )}
    >
      {#each ed.layersTopFirst as { layer, index } (layer.id)}
        {@const chosen = ed.several?.includes(layer) ?? index === ed.active}
        <li
          class:pe-active={index === ed.active}
          class:pe-chosen={ed.several && chosen}
          role="row"
          aria-selected={chosen}
          data-pe-layer={index}
        >
          <span class="pe-row" role="gridcell">
            <button
              type="button"
              class="pe-eye"
              aria-label={layer.visible ? ed.t('hideLayer') : ed.t('showLayer')}
              title={layer.visible ? ed.t('hideLayer') : ed.t('showLayer')}
              onclick={() => toggleRow(layer, 'visible')}
              ><Icon icon={layer.visible ? Eye : EyeOff} size={14} /></button
            >
            <button
              type="button"
              class="pe-lock"
              aria-pressed={Boolean(layer.locked)}
              aria-label={ed.t(layer.locked ? 'unlockLayer' : 'lockLayer')}
              title={ed.t(layer.locked ? 'unlockLayer' : 'lockLayer')}
              onclick={() => toggleRow(layer, 'locked')}
              data-pe-lock><Icon icon={layer.locked ? Lock : LockOpen} size={14} /></button
            >
            <button
              type="button"
              class="pe-thumb"
              aria-label={ed.t('layerPixels')}
              title={ed.t('layerPixels')}
              onclick={(e) =>
                e.ctrlKey || e.metaKey ? layerSelection(index) : choose(index, 'pixels', pickOf(e))}
              data-pe-layer-thumb><canvas {@attach thumb(() => layer.pixels)}></canvas></button
            >
            <LayerName
              name={index === 0 && layer.name === 'Background' ? ed.t('background') : layer.name}
              pressed={chosen}
              onclick={(e) => choose(index, 'pixels', pickOf(e))}
              onrename={(name) => enqueueLayer(ed.ctx, (i) => ed.doc.setLayer(i, { name }), layer)}
            />
          </span>
        </li>
      {/each}
    </ul>
  {/if}
  <div class="pe-layer-actions">
    <button
      type="button"
      aria-label={ed.t('newLayer')}
      title={`${ed.t('newLayer')} (${ed.keyHint('newLayer')})`}
      onclick={() => newLayer(ed)}
      data-pe-new-layer
      data-command="image.layers.new"><Icon icon={Plus} size={14} /></button
    >
    {#if hasOpenPicture}
      <button
        type="button"
        aria-label={ed.t('addPicture')}
        title={ed.t('addPicture')}
        onclick={() => addPicture(ed)}
        data-command="image.layers.add-picture"><Icon icon={ImagePlus} size={14} /></button
      >
    {/if}
    <button
      type="button"
      aria-label={ed.t('duplicateLayer')}
      title={ed.t('duplicateLayer')}
      onclick={() =>
        enqueueLayers(
          ed.ctx,
          (i) => ed.doc.duplicateLayer(i),
          (m, layers) => m.duplicateLayers(ed.doc, layers),
        )}
      data-command="image.layers.duplicate"><Icon icon={Copy} size={14} /></button
    >
    <button
      type="button"
      aria-label={ed.t('moveUp')}
      title={ed.t('moveUp')}
      onclick={() => enqueueLayer(ed.ctx, (i) => ed.doc.moveLayer(i, i + 1))}
      disabled={!!ed.several}
      data-command="image.layers.move-up"><Icon icon={ArrowUp} size={14} /></button
    >
    <button
      type="button"
      aria-label={ed.t('moveDown')}
      title={ed.t('moveDown')}
      onclick={() => enqueueLayer(ed.ctx, (i) => ed.doc.moveLayer(i, i - 1))}
      disabled={!!ed.several}
      data-command="image.layers.move-down"><Icon icon={ArrowDown} size={14} /></button
    >
    <button
      type="button"
      aria-label={ed.t('mergeDown')}
      title={`${ed.t('mergeDown')} (${ed.keyHint('mergeDown')})`}
      onclick={() => enqueueLayer(ed.ctx, (i) => ed.doc.mergeDown(i))}
      disabled={ed.active < 1 || !!ed.several}
      data-command="image.layers.merge-down"><Icon icon={Merge} size={14} /></button
    >
    <button
      type="button"
      aria-label={ed.t('addMask')}
      title={ed.t('addMask')}
      onclick={addMask}
      disabled={ed.activeLayer.mask || !!ed.several}
      data-pe-add-mask
      data-command="image.layers.mask"><Icon icon={RectangleCircle} size={14} /></button
    >
    <button
      type="button"
      aria-label={ed.t('layerStyle')}
      title={`${ed.t('layerStyle')}…`}
      onclick={async () => {
        const layer = ed.doc.layers[ed.active]!
        await (await import('../layers/style-dialog.svelte')).openLayerStyle(ed.ctx, layer)
      }}
      disabled={ed.activeLayer.group || ed.activeLayer.adjustment || !!ed.several}
      data-pe-layer-style
      data-command="image.layers.style"><span class="pe-fx" aria-hidden="true">fx</span></button
    >
    <button
      type="button"
      aria-label={ed.t('newAdjustmentLayer')}
      title={ed.t('newAdjustmentLayer')}
      aria-haspopup="menu"
      aria-expanded={ed.menu?.id === 'adjustment'}
      onclick={(e) => void adjustmentMenu(e.currentTarget)}
      data-pe-new-adjustment
      data-command="image.layers.adjustment"><Icon icon={Contrast} size={14} /></button
    >
    <button
      type="button"
      aria-label={ed.t('animation')}
      title={ed.animated ? ed.t('animation') : ed.t('makeAnimation')}
      aria-pressed={ed.animated ? !ed.framesClosed : undefined}
      onclick={() => void animation()}
      data-command="image.layers.animation"><Icon icon={Film} size={14} /></button
    >
    <button
      type="button"
      aria-label={ed.t('deleteLayer')}
      title={ed.t('deleteLayer')}
      onclick={() =>
        enqueueLayers(
          ed.ctx,
          (i) => ed.doc.removeLayer(i),
          (m, layers) => m.deleteLayers(ed.doc, layers),
        )}
      disabled={ed.layersTopFirst.length < 2}
      data-command="image.layers.delete"><Icon icon={Trash2} size={14} /></button
    >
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
    /* the header: the blend mode on its own row, Opacity and its field on the next */
    width: var(--pe-column-width);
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
  .pe-layers :global(li.pe-chosen) {
    background: var(--bg-selected);
  }
  /* the active one among several */
  .pe-layers :global(li.pe-chosen.pe-active) {
    position: relative;
  }
  .pe-layers :global(li.pe-chosen.pe-active)::before {
    content: '';
    position: absolute;
    inset-block: 4px;
    inset-inline-start: 0;
    width: 3px;
    border-radius: 2px;
    background: var(--accent, var(--color-btn-primary));
  }
  /* a grid's row holds cells; the row lays out what is in its one */
  .pe-layers :global(.pe-row) {
    display: contents;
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
  /* the "fx" mark of layer styles: a styled row's badge (layers/LayersPanel.svelte) and the
     Layer style button, never a sparkle (which reads as AI; image-editor.md, Layer styles) */
  .pe-layers :global(.pe-fx) {
    font-size: 11px;
    font-style: italic;
    color: var(--text-secondary);
  }
  /* on the button it fills the 14 px icon slot in its neighbours' colour (grey would read as
     disabled), as their icons do */
  .pe-layer-actions .pe-fx {
    color: currentColor;
    display: block;
    width: 14px;
    height: 14px;
    line-height: 14px;
    text-align: center;
  }
  /* the header (owner decision, 2026-12-06): the blend mode takes its own full row, so every
     mode's name shows in full in every language; Opacity and its field are on the row below,
     whose room is kept while the slider field loads (Budgets), so nothing moves */
  .pe-layers-head {
    display: flex;
    flex-wrap: wrap;
    /* the rows from the top: the blend row stays put while the Opacity row arrives */
    align-content: flex-start;
    align-items: center;
    gap: 6px;
    min-height: calc(2 * 28px + 6px);
  }
  /* the field's host is display: contents: its menu-select is the row's item */
  .pe-layers-head :global(.menu-select:has(.pe-blend)) {
    flex: 1 0 100%;
    min-width: 0;
  }
  .pe-layers-head :global(.pe-blend) {
    width: 100%;
  }
  .pe-layers-head :global(.gladoffice-slider-input) {
    box-sizing: border-box;
    width: 4em;
    height: 28px;
  }
  /* the rows of both lists (the full panel's too), like Photoshop's: about 38 px, the eye,
     the lock, a 32 px thumbnail framed in --layer-thumb-border, the name */
  .pe-layers :global(:is(ul, .pe-full-layers) > li) {
    min-height: 38px;
    gap: 2px;
  }
  /* a finger holds a row to choose it: no callout, no selected text */
  .pe-layers :global(:is(button.pe-layer-name, .pe-thumb)) {
    -webkit-touch-callout: none;
    user-select: none;
  }
  .pe-layers :global(.pe-thumb) {
    flex: none;
    box-sizing: border-box;
    width: 34px;
    min-width: 34px;
    height: 34px;
    padding: 0;
    border: 1px solid var(--layer-thumb-border);
    border-radius: 0;
  }
  .pe-layers :global(.pe-thumb canvas) {
    display: block;
    max-width: 32px;
    max-height: 32px;
  }
  /* an unlocked row's lock shows on hover or focus (always on a touch screen); a locked one always */
  .pe-layers :global(.pe-lock:not([aria-pressed='true'])) {
    opacity: 0;
  }
  .pe-layers :global(li:is(:hover, :focus-within) .pe-lock) {
    opacity: 1;
  }
  @media (pointer: coarse) {
    .pe-layers :global(.pe-lock:not([aria-pressed='true'])) {
      opacity: 1;
    }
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
