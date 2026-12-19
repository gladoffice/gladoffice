<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { t } from '../../i18n'
  import { fillToCss } from '../../utils/fills'
  import type { BackgroundImage, Fill, PatternFill, SketchFill } from '../../types'
  import Popover from '../ui/Popover.svelte'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'

  let {
    value,
    onChange,
    allowGradient = false,
    label = 'Color',
    pattern = null,
    onPattern,
    texture = null,
    onTexture,
    sketch = null,
    onSketch,
    command,
  }: {
    value: Fill
    onChange: (fill: Fill) => void
    allowGradient?: boolean
    /** English source; translated here */
    label?: string
    /** a shape's pattern fill (ColorPicker) */
    pattern?: PatternFill | null
    onPattern?: (pattern: PatternFill | null) => void
    /** a procedural texture fill (ColorPicker) */
    texture?: BackgroundImage | null
    onTexture?: (image: BackgroundImage | null, transient?: boolean) => void
    /** a shape's hand-drawn fill (ColorPicker's Sketch tab) */
    sketch?: SketchFill | null
    onSketch?: (sketch: SketchFill | null, transient?: boolean, keep?: boolean) => void
    /** the coverage id, as `data-command` (docs/testing/coverage.md) */
    command?: string
  } = $props()
</script>

<!-- five fill tabs need a little more room than four -->
<Popover width={onSketch ? 296 : 252}>
  {#snippet trigger(open)}
    <button
      type="button"
      title={t(label)}
      aria-label={t(label)}
      data-command={command ?? `picker.color.${label}`}
      class="swatch"
      class:open
      style:background={fillToCss(value)}
    ></button>
  {/snippet}
  {#snippet children()}
    <LazyPart
      part={lazyParts.colorPicker}
      {value}
      {onChange}
      {allowGradient}
      {pattern}
      {onPattern}
      {texture}
      {onTexture}
      {sketch}
      {onSketch}
    />
  {/snippet}
</Popover>

<style>
  .swatch {
    height: 1.75rem;
    width: 1.75rem;
    flex-shrink: 0;
    cursor: pointer;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    box-shadow: inset 0 2px 4px 0 var(--ab-black-5);
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .swatch:hover {
      scale: 105% 105%;
    }
  }

  .swatch.open {
    box-shadow:
      0 0 0 2px var(--color-brand-400),
      inset 0 2px 4px 0 var(--ab-black-5);
  }
</style>
