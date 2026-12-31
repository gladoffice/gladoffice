<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Fill, GroupElement } from '../../types'
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { motionCategory, templateCategory } from '../../animation/motion-category'
  import { motionParts } from '../../utils/assetMotion'
  import { setAssetSwatch } from '../../utils/assetSwatches'
  import { getEditorConfig } from '../config'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import AssetMotionMenu from './AssetMotionMenu.svelte'

  /**
   * A native SVG asset's swatches (docs/spec/svg-asset-library.md, 11): per swatch a chip of
   * its base colour, its id and a smaller chip per tone, each titled with its reference; a
   * change recolours every shape of the asset that names it (a drag in the picker is one
   * undo step). After them, the Motion menu of a drawing with parts that move (section 10).
   */
  let { group }: { group: GroupElement } = $props()

  const { templates } = getEditorConfig()
  // a pixel asset's frames (rig `frames`) already play their clip as Custom motion steps
  const moves = $derived(
    !!group.assetId &&
      group.assetRig?.id !== 'frames' &&
      motionParts(group).length > 0 &&
      motionCategory(editor.doc, templateCategory(templates, editor.doc)) !== 'print',
  )

  const edit = (change: (group: GroupElement) => void) => {
    const id = group.id
    const pageIndex = editor.pageIndex
    editor.mapDocument((d) => {
      const g = findElement(d.pages[pageIndex]!, id)
      if (g?.type === 'group') change(g)
    })
  }
  const set = (ref: string, fill: Fill) => {
    if (typeof fill === 'string') edit((g) => setAssetSwatch(g, ref, fill))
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
  {#if moves}
    {#key group.id}<AssetMotionMenu {group} {edit} />{/key}
  {/if}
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
