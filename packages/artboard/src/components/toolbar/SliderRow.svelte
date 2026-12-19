<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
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
    command,
  }: {
    label: string
    display: string
    value: number
    min: number
    max: number
    step?: number
    onChange: (v: number) => void
    /** the coverage id, as `data-command` (docs/testing/coverage.md) */
    command?: string
  } = $props()
</script>

<div class="slider-row">
  <div class="head">
    <span class="label">{label}</span>
    <span class="value">{display}</span>
  </div>
  <GestureSlider {value} {min} {max} {step} {onChange} {label} {command} />
</div>

<style>
  .slider-row {
    margin-bottom: 0.625rem;
  }

  .slider-row:last-child {
    margin-bottom: 0;
  }

  .head {
    margin-bottom: 0.25rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .label {
    font-weight: 500;
    color: var(--color-ink-600);
  }

  .value {
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }
</style>
