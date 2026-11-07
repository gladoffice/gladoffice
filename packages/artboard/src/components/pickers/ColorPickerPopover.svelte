<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { t } from '../../i18n'
  import { fillToCss } from '../../utils/fills'
  import type { BackgroundImage, Fill, PatternFill } from '../../types'
  import Popover from '../ui/Popover.svelte'
  import ColorPicker from './ColorPicker.svelte'

  let {
    value,
    onChange,
    allowGradient = false,
    label = 'Color',
    pattern = null,
    onPattern,
    texture = null,
    onTexture,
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
  } = $props()
</script>

<Popover width={252}>
  {#snippet trigger(open)}
    <button
      type="button"
      title={t(label)}
      aria-label={t(label)}
      class="h-7 w-7 shrink-0 cursor-pointer rounded-lg border border-ink-200 shadow-inner transition-transform hover:scale-105 {open
        ? 'ring-2 ring-brand-400'
        : ''}"
      style:background={fillToCss(value)}
    ></button>
  {/snippet}
  {#snippet children()}
    <ColorPicker {value} {onChange} {allowGradient} {pattern} {onPattern} {texture} {onTexture} />
  {/snippet}
</Popover>
