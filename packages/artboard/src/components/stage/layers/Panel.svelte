<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { X } from 'lucide'
  import { blobToDataUrl } from '@gladoffice/platform/base64'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { svgSamples } from '../../../host/capabilities'
  import { t } from '../../../i18n'
  import type { MessageKey } from '../../../i18n/en'
  import { stageOf, type StageTarget } from '../../../stage/edit'
  import { layerDepth, MAX_PANEL_DEPTH } from '../../../stage/layers/depth'
  import {
    addLayer,
    applyPreset,
    moveLayer,
    removeLayer,
    setLayerDepth,
    setLayers,
  } from '../../../stage/layers/edit'
  import { LAYER_PRESETS } from '../../../stage/layers/presets'
  import { cleanLayers, MAX_LAYERS } from '../../../stage/layers/sanitize'
  import { assetUrl } from '../../../stage/strip/assets'
  import { STRIP_THEMES, type StripTheme } from '../../../stage/strip/themes'
  import { editor } from '../../../store/editorStore.svelte'
  import type { CanvasStage, Stage, StageBackLayer } from '../../../types-stage'
  import { errorToast } from '../../overlays.svelte'
  import { stageView } from '../state.svelte'
  import { libraryAssets, readAsset } from '../strip/library'

  let { target }: { target: StageTarget } = $props()

  const THEME_NAMES: Record<string, MessageKey> = {
    meadow: 'Meadow|platformer theme',
    cave: 'Cave|platformer theme',
    park: 'Park|platformer theme',
    toytown: 'Toytown|platformer theme',
    track: 'Running track|platformer theme',
    street: 'City street|platformer theme',
    'snow-town': 'Snowy town|platformer theme',
    'ski-slope': 'Ski slope|platformer theme',
    'ski-jump': 'Ski-jump hill|platformer theme',
    'snow-forest': 'Winter forest|platformer theme',
    alpine: 'Alpine ridge|platformer theme',
    'dirt-track': 'Dirt track|platformer theme',
  }
  const LANDSCAPE_NAMES: Record<string, MessageKey> = {
    'snow-mountains': 'Snow mountains|layer preset',
    meadow: 'Meadow|layer preset',
    city: 'City|layer preset',
    'starry-sky': 'Starry sky|layer preset',
    'winter-forest': 'Winter forest|layer preset',
    'alpine-ridge': 'Alpine ridge|layer preset',
    'ski-jump': 'Ski-jump hill|layer preset',
    'snowy-village': 'Snowy village|layer preset',
  }
  const LANDSCAPES = LAYER_PRESETS.filter(({ group }) => group === 'landscape')
  const PLATFORMERS = LAYER_PRESETS.filter(({ group }) => group === 'platformer')
  const LAYER_MIME = 'application/x-gladoffice-stage-layer'

  const stage = $derived(stageOf(editor.doc, target))
  const layers = $derived(stage?.layers ?? [])
  let menu = $state<'choices' | 'picture' | 'gradient' | 'pieces' | null>(null)
  let fileInput = $state<HTMLInputElement>()
  let query = $state('')
  let pictures = $state.raw<{ id: string; name: string; svg: string }[]>([])
  let first = $state('#8ec9ee')
  let second = $state('#e6f4ea')
  let busy = $state(false)
  let dragging = $state(false)

  // Discard a search when its field changes or closes.
  $effect(() => {
    const q = menu === 'picture' ? query.trim() : ''
    pictures = []
    if (!q) return
    let active = true
    void (async () => {
      const [{ searchSvgAssets }, list] = await Promise.all([svgSamples(), libraryAssets()])
      const matches = searchSvgAssets(list, q)
        .filter(
          (asset) =>
            !asset.id.startsWith('people-') &&
            !('category' in asset && asset.category === 'people'),
        )
        .slice(0, 24)
      const loaded = await Promise.all(
        matches.map(async ({ id, name }) => {
          const svg = await readAsset(id)
          return svg ? [{ id, name, svg }] : []
        }),
      )
      if (active) pictures = loaded.flat()
    })().catch((error) => {
      if (active) errorToast(t('Could not import {name}', { name: q }), error)
    })
    return () => {
      active = false
    }
  })

  $effect(() => () => {
    stageView.layerPreview = null
  })

  function edit(change: (draft: Stage) => void, where = target) {
    editor.mapDocument((doc) => {
      const draft = stageOf(doc, where)
      if (draft) change(draft)
    })
  }

  function add(layer: StageBackLayer, svgs?: Record<string, string>) {
    edit((draft) => addLayer(draft, layer, svgs))
    menu = null
  }

  async function load(name: string, prepare: (before: Stage) => Promise<(draft: Stage) => void>) {
    const where = target
    const before = stage
    if (!before) return
    busy = true
    try {
      const change = await prepare(before)
      if (stageOf(editor.doc, where) === before) {
        edit(change, where)
        menu = null
      }
    } catch (error) {
      errorToast(t('Could not import {name}', { name }), error)
    } finally {
      busy = false
    }
  }

  function addFile(input: HTMLInputElement) {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    void load(file.name, async () => {
      const src = await blobToDataUrl(file)
      const layer = cleanLayers([{ src, depth: 0.3, name: file.name }])?.[0]
      if (!layer) throw new Error('Choose a PNG, JPEG or WebP picture')
      return (draft) => addLayer(draft, layer)
    })
  }

  async function neededAsset(id: string) {
    const svg = await readAsset(id)
    if (!svg) throw new Error(`Missing SVG asset: ${id}`)
    return svg
  }

  function addPieces(theme: StripTheme) {
    const name = t(THEME_NAMES[theme.id]!)
    void load(name, async (before) => {
      const assets = [...theme.lane[0]!.assets]
      const svgs = Object.fromEntries(
        await Promise.all(
          assets.map(async (id) => [id, before.assets?.[id] ?? (await neededAsset(id))] as const),
        ),
      )
      const layer: StageBackLayer = {
        pieces: { assets, every: 900, height: 0.07, lift: [0, 0] },
        depth: 1.25,
        name,
      }
      return (draft) => addLayer(draft, layer, svgs)
    })
  }

  function choosePreset(select: HTMLSelectElement) {
    const id = select.value
    const name = select.selectedOptions[0]!.text
    select.value = ''
    if (!id) return
    void load(name, async (before) => {
      const next: CanvasStage = { kind: 'canvas', assets: before.assets }
      await applyPreset(next, id, neededAsset)
      return (draft) => {
        draft.assets = { ...draft.assets, ...next.assets }
        setLayers(draft, next.layers ?? null)
      }
    })
  }

  function layerName(layer: StageBackLayer) {
    if (layer.name) return layer.name
    if (layer.pieces) return t('Theme pieces|stage layer')
    if (layer.colors) return t('Gradient|stage layer')
    return t('Picture|stage layer')
  }

  function pictureOf(layer: StageBackLayer) {
    const id = layer.asset ?? layer.pieces?.assets[0]
    const svg = id && stage?.assets?.[id]
    return layer.src ?? (svg ? assetUrl(svg) : undefined)
  }

  function moveWithKeys(e: KeyboardEvent & { currentTarget: HTMLElement }, index: number) {
    if (e.target !== e.currentTarget || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown'))
      return
    e.preventDefault()
    e.stopPropagation()
    const to = index + (e.key === 'ArrowUp' ? -1 : 1)
    if (to < 0 || to >= layers.length) return
    const row = e.currentTarget.parentElement?.children[to] as HTMLElement | undefined
    edit((draft) => moveLayer(draft, index, to))
    row?.focus()
  }

  function drop(e: DragEvent, to: number) {
    if (!dragging || !e.dataTransfer) return
    e.preventDefault()
    dragging = false
    const from = e.dataTransfer.getData(LAYER_MIME)
    if (from) edit((draft) => moveLayer(draft, Number(from), to))
  }
</script>

<section class="background-layers" aria-label={t('Background layers|stage')}>
  <h3>{t('Background layers|stage')}</h3>
  <ul>
    {#each layers as layer, index (index)}
      {@const name = layerName(layer)}
      {@const src = pictureOf(layer)}
      {@const colors = layer.colors}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (focused rows take Alt+Arrow to reorder) -->
      <li
        class="layer-row"
        data-stage-layer={index}
        aria-label={name}
        tabindex="0"
        draggable="true"
        onkeydown={(e) => moveWithKeys(e, index)}
        ondragstart={(e) => {
          if (!e.dataTransfer) return
          dragging = true
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData(LAYER_MIME, String(index))
        }}
        ondragend={() => (dragging = false)}
        ondragover={(e) => {
          if (dragging) e.preventDefault()
        }}
        ondrop={(e) => drop(e, index)}
      >
        {#if src}
          <img class="thumbnail" {src} alt="" draggable="false" />
        {:else}
          <div
            class="thumbnail"
            style:background={colors &&
              (colors.length > 1 ? `linear-gradient(${colors.join(', ')})` : colors[0])}
          ></div>
        {/if}
        <div class="depth">
          <input
            type="range"
            min="0"
            max={MAX_PANEL_DEPTH}
            step="0.05"
            value={stageView.layerPreview?.index === index
              ? stageView.layerPreview.depth
              : layerDepth(layer)}
            data-layer-depth
            aria-label={t('Depth of {name}|layer depth', { name })}
            oninput={(e) =>
              (stageView.layerPreview = { index, depth: e.currentTarget.valueAsNumber })}
            onchange={(e) => {
              const depth = e.currentTarget.valueAsNumber
              edit((draft) => setLayerDepth(draft, index, depth))
              stageView.layerPreview = null
            }}
            onblur={() => (stageView.layerPreview = null)}
          />
          <div class="ends" aria-hidden="true">
            <span>{t('Far|layer depth')}</span>
            <span>{t('Near|layer depth')}</span>
          </div>
        </div>
        <button
          type="button"
          class="remove"
          data-layer-remove
          aria-label={t('Remove layer|stage layers')}
          onclick={() => edit((draft) => removeLayer(draft, index))}
          ><Icon icon={X} size={14} /></button
        >
      </li>
    {/each}
  </ul>
  <button
    type="button"
    data-layer-add
    aria-expanded={menu !== null}
    disabled={busy || (layers.length >= MAX_LAYERS && !menu)}
    onclick={() => (menu = menu ? null : 'choices')}>{t('+ Add layer|stage layers')}</button
  >
  <input
    bind:this={fileInput}
    type="file"
    accept="image/png,image/jpeg,image/webp"
    aria-label={t('Picture from a file…|stage layer')}
    hidden
    onchange={(e) => addFile(e.currentTarget)}
  />
  {#if menu === 'choices'}
    <div class="choices">
      <button
        type="button"
        onclick={() => {
          query = ''
          menu = 'picture'
        }}>{t('Picture|stage layer')}</button
      >
      <button type="button" onclick={() => fileInput?.click()}
        >{t('Picture from a file…|stage layer')}</button
      >
      <button type="button" onclick={() => (menu = 'gradient')}>{t('Gradient|stage layer')}</button>
      <button type="button" onclick={() => (menu = 'pieces')}
        >{t('Theme pieces|stage layer')}</button
      >
    </div>
  {:else if menu === 'picture'}
    <input
      class="search"
      type="search"
      bind:value={query}
      aria-label={t('Search pictures|stage layer')}
      placeholder={t('Search pictures|stage layer')}
    />
    <div class="pictures">
      {#each pictures as { id, name, svg } (id)}
        <button
          type="button"
          aria-label={name}
          title={name}
          onclick={() => add({ asset: id, depth: 0.3, name }, { [id]: svg })}
        >
          <img src={assetUrl(svg)} alt="" />
        </button>
      {/each}
    </div>
  {:else if menu === 'gradient'}
    <div class="colours">
      <input type="color" aria-label={t('Colour|stage layer')} bind:value={first} />
      <input type="color" aria-label={t('Colour|stage layer')} bind:value={second} />
      <button type="button" onclick={() => add({ colors: [first, second], depth: 0 })}
        >{t('Gradient|stage layer')}</button
      >
    </div>
  {:else if menu === 'pieces'}
    <select
      class="artboard-select"
      aria-label={t('Theme pieces|stage layer')}
      disabled={busy}
      onchange={(e) => {
        const theme = STRIP_THEMES.find(({ id }) => id === e.currentTarget.value)
        e.currentTarget.value = ''
        if (theme) addPieces(theme)
      }}
    >
      <option value="">{t('Theme pieces|stage layer')}</option>
      {#each STRIP_THEMES as { id } (id)}
        <option value={id}>{t(THEME_NAMES[id]!)}</option>
      {/each}
    </select>
  {/if}
  <select
    class="artboard-select"
    data-layer-preset
    aria-label={t('Presets|stage layers')}
    disabled={busy}
    onchange={(e) => choosePreset(e.currentTarget)}
  >
    <option value="">{t('Presets|stage layers')}</option>
    {#each LANDSCAPES as { id } (id)}
      <option value={id}>{t(LANDSCAPE_NAMES[id]!)}</option>
    {/each}
    <optgroup label={t('Platformer|stage kind')}>
      {#each PLATFORMERS as { id } (id)}
        <option value={id}>{t(THEME_NAMES[id.slice('platformer-'.length)]!)}</option>
      {/each}
    </optgroup>
  </select>
</section>

<style>
  .background-layers,
  .choices {
    display: grid;
    gap: 0.375rem;
  }

  .background-layers {
    margin-top: 0.5rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--color-ink-100);
  }

  h3 {
    margin: 0;
    font-size: 0.75rem;
    color: var(--color-ink-900);
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .layer-row {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr) auto;
    gap: 0.375rem;
    align-items: center;
    padding: 0.25rem;
    border-radius: 0.25rem;
    cursor: grab;
  }

  .thumbnail {
    width: 32px;
    height: 18px;
    border-radius: 0.125rem;
    background: var(--color-ink-50);
    object-fit: cover;
  }

  .depth input {
    display: block;
    width: 100%;
    margin: 0;
  }

  .ends {
    display: flex;
    justify-content: space-between;
    color: var(--color-ink-500);
    font-size: 0.6875rem;
  }

  button,
  .search {
    min-height: 1.75rem;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    padding-inline: 0.5rem;
    background: var(--color-surface);
    color: var(--color-ink-800);
  }

  button:not(:disabled) {
    cursor: pointer;
  }

  button:hover:not(:disabled) {
    background: var(--color-ink-50);
  }

  .remove {
    display: grid;
    width: 1.75rem;
    padding: 0;
    place-items: center;
  }

  .choices button {
    text-align: start;
  }

  .colours {
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .pictures {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.25rem;
  }

  .pictures button {
    aspect-ratio: 1;
    padding: 0.25rem;
    overflow: hidden;
  }

  .pictures img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
</style>
