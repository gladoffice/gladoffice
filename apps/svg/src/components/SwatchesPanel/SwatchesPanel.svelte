<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Paint, Swatch } from '../../model/types'
  import { getEditor } from '../../store/editor.svelte'
  import { SetSwatchCommand } from '../../store/swatch-commands'
  import ColorPicker from '../ColorPicker/ColorPicker.svelte'
  import { hexColor, parseColor } from '../ColorPicker/color'

  /**
   * The Swatches tab (docs/spec/svg-asset-library.md, 12): a row per swatch with its base
   * chip, its id and a smaller chip per tone; each chip opens the colour picker.
   */
  const editor = getEditor()
  const { t } = editor
  const swatches = $derived(editor.document.project.swatches ?? [])
  // the swatch as it was when a picker drag began: the tones are offset from it
  let drag: { key: string; origin: Swatch } | null = null

  function change(swatch: Swatch, ref: string, paint: Paint, mergeKey: string) {
    if (paint.kind !== 'solid') return
    if (drag?.key !== mergeKey) drag = { key: mergeKey, origin: swatch }
    const color = hexColor(parseColor(paint.color))
    editor.document.execute(SetSwatchCommand(ref, color, mergeKey, drag.origin))
  }
</script>

<div class="swatches-panel" role="list" aria-label={t('swatches.panel')}>
  {#each swatches as swatch (swatch.id)}
    <div class="swatch-row" role="listitem" data-swatch-row={swatch.id}>
      <ColorPicker
        compact
        label={swatch.id}
        kinds={['solid']}
        paint={{ kind: 'solid', color: swatch.color }}
        onChange={(paint, mergeKey) => change(swatch, swatch.id, paint, mergeKey)}
      />
      <span class="swatch-id">{swatch.id}</span>
      {#each Object.entries(swatch.tones ?? {}) as [tone, color] (tone)}
        <span class="swatch-tone">
          <ColorPicker
            compact
            label={`${swatch.id}.${tone}`}
            kinds={['solid']}
            paint={{ kind: 'solid', color }}
            onChange={(paint, mergeKey) => change(swatch, `${swatch.id}.${tone}`, paint, mergeKey)}
          />
        </span>
      {/each}
    </div>
  {/each}
</div>

<style>
  .swatches-panel {
    display: grid;
    align-content: start;
    gap: var(--space-1);
    min-height: 0;
    padding: var(--space-2);
    overflow: auto;
  }

  /* the popover opens under the row, aligned to its end, so it stays inside the panel */
  .swatch-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 28px;
  }

  .swatch-row :global(.color-picker) {
    position: static;
  }

  .swatch-row :global(.paint-trigger.is-compact) {
    display: inline-grid;
    width: auto;
    grid-template-columns: 16px;
    padding: 3px;
    cursor: pointer;
  }

  .swatch-tone :global(.paint-trigger.is-compact) {
    padding: 2px;
    grid-template-columns: 12px;
  }

  .swatch-tone :global(.paint-chip) {
    width: 12px;
    height: 12px;
  }

  .swatch-id {
    flex: 1;
    overflow: hidden;
    color: var(--text);
    font-size: var(--text-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
