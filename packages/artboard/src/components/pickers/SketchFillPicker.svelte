<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import {
    SKETCH_FILL_STYLES,
    SKETCH_RANGES,
    type SketchFill,
    type SketchFillStyle,
  } from '../../types'
  import { drawnSvg } from '../../utils/drawn'
  import { sketchFillGeometry, sketchParams } from '../../utils/sketchFill'
  import { t } from '../../i18n'
  import SliderRow from '../toolbar/SliderRow.svelte'

  /**
   * The fill picker's Sketch tab (docs/spec/editors/design-formatting.md, Hand-drawn fills):
   * the four styles drawn with the real geometry, then angle, gap, line width and roughness.
   * The colour is the fill's, picked below the tab as a solid colour is.
   */
  let {
    sketch,
    color,
    onChange,
  }: {
    sketch: SketchFill
    /** the fill colour the strokes are drawn in */
    color: string
    onChange: (sketch: SketchFill, transient?: boolean) => void
  } = $props()

  const p = $derived(sketchParams(sketch))
  /** the rows' direction folded into −90° to 90° (the same rows), as the slider and label show it */
  const angle = $derived(Math.round(((((p.angle + 90) % 180) + 180) % 180) - 90))
  const NAMES: Record<SketchFillStyle, string> = {
    hachure: 'Hachure',
    'cross-hatch': 'Cross-hatch',
    zigzag: 'Zigzag',
    dots: 'Dots',
  }
  /** a style's swatch: a 32 px square filled with it at the current angle and roughness */
  const preview = (style: SketchFillStyle) =>
    drawnSvg(
      sketchFillGeometry({
        id: `sketch-preview-${style}`,
        d: 'M3 3L29 3L29 29L3 29Z',
        fill: { style, angle: p.angle, gap: 5, width: 1.2, roughness: p.roughness },
      }),
      color,
    )
  const patch = (next: Partial<SketchFill>, transient = false) =>
    onChange({ ...sketch, ...next }, transient)
</script>

<div data-sketch-picker>
  <div class="styles" data-sketch-styles>
    {#each SKETCH_FILL_STYLES as style (style)}
      <button
        type="button"
        data-sketch-style={style}
        title={t(NAMES[style])}
        aria-label={t(NAMES[style])}
        aria-pressed={p.style === style}
        class="artboard-checker style"
        class:on={p.style === style}
        onclick={() => patch({ style })}
      >
        <svg viewBox="0 0 32 32" class="art" aria-hidden="true">
          {@html trustedHtml(preview(style))}
        </svg>
      </button>
    {/each}
  </div>
  <div class="sliders">
    <SliderRow
      label={t('Angle')}
      command="picker.sketch.Angle"
      display="{angle}°"
      value={angle}
      min={-90}
      max={90}
      onChange={(angle) => patch({ angle }, true)}
    />
    <SliderRow
      label={t('Gap')}
      command="picker.sketch.Gap"
      display="{p.gap} px"
      value={p.gap}
      min={SKETCH_RANGES.gap[0]}
      max={SKETCH_RANGES.gap[1]}
      onChange={(gap) => patch({ gap }, true)}
    />
    <SliderRow
      label={t('Line width')}
      command="picker.sketch.Line width"
      display="{p.width} px"
      value={p.width}
      min={0.5}
      max={8}
      step={0.5}
      onChange={(width) => patch({ width }, true)}
    />
    <SliderRow
      label={t('Roughness')}
      command="picker.sketch.Roughness"
      display="{Math.round(p.roughness * 100)}%"
      value={Math.round(p.roughness * 100)}
      min={0}
      max={100}
      onChange={(v) => patch({ roughness: v / 100 }, true)}
    />
  </div>
</div>

<style>
  .styles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .style {
    height: 2.5rem;
    overflow: hidden;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: color-mix(in oklab, var(--color-ink-200) 70%, transparent);
    cursor: pointer;
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .style:hover {
      scale: 105% 105%;
    }
  }

  .style.on {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .art {
    display: block;
    height: 100%;
    width: 100%;
  }

  .sliders {
    margin-top: 0.75rem;
  }
</style>
