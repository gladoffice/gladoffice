<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A dialog's number field. With a unit it shows the unit inside the field and takes a typed
     value with a unit (`1in`, `16px`, `12磅`), converted to the field's unit
     (docs/spec/shell.md, UI consistency › Units inside number fields); a measuring unit the
     shared units do not convert (m, ft) is only shown. -->
<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements';
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte';
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte';
  import { unitOf } from '@gladoffice/ui/units';
  import { input } from './form';
  let {
    value = $bindable(),
    unit = '',
    class: className = '',
    min,
    max,
    step,
    disabled,
    ...rest
  }: Omit<HTMLInputAttributes, 'value' | 'type' | 'oninput' | 'class'> & {
    value: number;
    /** the field's unit, drawn inside it (pt, mm, %, °; m and ft only shown) */
    unit?: string;
    class?: string;
  } = $props();
  /** the unit typed values convert to; null when there is none or it only shows */
  const known = $derived(unit ? unitOf(unit) : null);
  const bound = (n: HTMLInputAttributes['min'], fallback: number) =>
    n === undefined || n === null || n === '' ? fallback : Number(n);
</script>

{#if known}
  <UnitField
    value={Number.isFinite(value) ? value : null}
    unit={known}
    min={bound(min, -Infinity)}
    max={bound(max, Infinity)}
    step={bound(step, 1)}
    disabled={!!disabled}
    class="{input} {className}"
    boxClass="pdf-unit-box"
    attrs={rest as Record<string, string | number | boolean | undefined>}
    oninput={(n) => (value = n)}
    onCommit={(n) => {
      if (n !== null) value = n;
    }}
  />
{:else if unit}
  <UnitBox {unit} class="pdf-unit-box">
    {#snippet children(unitId)}
      <input
        {...rest}
        {min}
        {max}
        {step}
        {disabled}
        type="number"
        class={[input, className]}
        aria-describedby={unitId}
        value={Number.isFinite(value) ? value : ''}
        oninput={(event) => {
          const n = Number(event.currentTarget.value);
          if (Number.isFinite(n)) value = n;
        }}
      />
    {/snippet}
  </UnitBox>
{:else}
  <input
    {...rest}
    {min}
    {max}
    {step}
    {disabled}
    type="number"
    class={[input, className]}
    value={Number.isFinite(value) ? value : ''}
    oninput={(event) => {
      const n = Number(event.currentTarget.value);
      if (Number.isFinite(n)) value = n;
    }}
  />
{/if}
