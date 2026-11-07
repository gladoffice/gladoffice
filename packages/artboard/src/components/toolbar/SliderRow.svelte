<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import GestureSlider from '../ui/GestureSlider.svelte'

  let {
    label,
    display,
    value,
    min,
    max,
    step = 1,
    onChange,
  }: {
    label: string
    display: string
    value: number
    min: number
    max: number
    step?: number
    onChange: (v: number) => void
  } = $props()
</script>

<div class="mb-2.5 last:mb-0">
  <div class="mb-1 flex items-center justify-between text-xs">
    <span class="font-medium text-ink-600">{label}</span>
    <span class="tabular-nums text-ink-400">{display}</span>
  </div>
  <GestureSlider {value} {min} {max} {step} {onChange} {label} />
</div>
