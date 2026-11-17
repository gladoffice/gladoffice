<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Fill, GroupElement } from '../../types'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { setAssetSwatch } from '../../utils/assetSwatches'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'

  /**
   * A native SVG asset's swatches (docs/spec/svg-asset-library.md, 11): per swatch a chip of
   * its base colour, its id and a smaller chip per tone, each titled with its reference; a
   * change recolours every shape of the asset that names it (a drag in the picker is one
   * undo step).
   */
  let { group }: { group: GroupElement } = $props()

  const set = (ref: string, fill: Fill) => {
    if (typeof fill !== 'string') return
    const id = group.id
    const pageIndex = editor.pageIndex
    editor.mapDocument(
      (d) => {
        const g = findElement(d.pages[pageIndex]!, id)
        if (g?.type === 'group') setAssetSwatch(g, ref, fill)
      },
      { transient: true },
    )
  }
</script>

<div class="asset-swatches" data-asset-swatches>
  {#each group.assetSwatches ?? [] as swatch (swatch.id)}
    <div class="row" data-asset-swatch={swatch.id}>
      <ColorPickerPopover
        label={swatch.id}
        value={swatch.color}
        onChange={(fill) => set(swatch.id, fill)}
      />
      <span class="id">{swatch.id}</span>
      {#each Object.entries(swatch.tones ?? {}) as [tone, color] (tone)}
        <span class="tone" data-asset-swatch-tone="{swatch.id}.{tone}">
          <ColorPickerPopover
            label="{swatch.id}.{tone}"
            value={color}
            onChange={(fill) => set(`${swatch.id}.${tone}`, fill)}
          />
        </span>
      {/each}
    </div>
  {/each}
</div>

<style>
  .asset-swatches {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 0.75rem;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .id {
    font-size: 0.75rem;
    color: var(--color-ink-500);
    white-space: nowrap;
  }

  /* a tone's chip is smaller than its base's */
  .tone {
    display: contents;
  }

  .tone :global(.swatch) {
    height: 1.25rem;
    width: 1.25rem;
  }
</style>
