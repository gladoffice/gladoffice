<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE. -->
<!-- The artboard's compact number field: a hint before it, the shared UnitField inside, its
     unit drawn in the field (docs/spec/shell.md, UI consistency › Units inside number fields;
     a typed `12pt` converts to the field's unit). -->
<script lang="ts">
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { formatUnitValue, parseUnitValue, type Unit } from '@gladoffice/ui/units'

  let {
    value,
    onCommit,
    min = -99999,
    max = 99999,
    step = 1,
    unit,
    width = 64,
    label,
    ariaLabel,
    blurOnEnter = false,
    command,
    parse,
  }: {
    value: number
    onCommit: (v: number) => void
    min?: number
    max?: number
    step?: number
    /** the unit inside the field (px, pt, °, °/s, %, s, ms, ×); none for a plain count or a
     *  3D scene's own units (a bare number only) */
    unit?: Unit
    /** the width of the number, px (the unit adds its own room) */
    width?: number
    /** the hint before the field */
    label?: string
    /** the field's name when its visible name is elsewhere (a row heading) */
    ariaLabel?: string
    /** Enter commits by leaving the field, so the next Ctrl+Z undoes the edit in the editor
     *  rather than the text in the field */
    blurOnEnter?: boolean
    /** the coverage id, as `data-command` (docs/testing/coverage.md) */
    command?: string
    /** reads typed text in the field's unit where it differs from the plain conversion (a
     *  deck's `24px` is 24 deck px, 12 pt); null for text it cannot read */
    parse?: (text: string) => number | null
  } = $props()

  const fieldUnit = $derived(unit ?? '')

  /** Before the field reads typed text (Enter, a step, leaving it), `parse`'s reading
   *  replaces it, so the shared field commits that value. */
  function reread(event: Event): void {
    const input = event.target
    if (!parse || !(input instanceof HTMLInputElement)) return
    if (event instanceof KeyboardEvent && !['Enter', 'ArrowUp', 'ArrowDown'].includes(event.key))
      return
    const own = parse(input.value)
    if (own === null || own === parseUnitValue(input.value, fieldUnit)) return
    input.value = formatUnitValue(own, 6)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }
</script>

<label
  class="number-field"
  style:--number-width="{width}px"
  onkeydowncapture={reread}
  onblurcapture={reread}
>
  {#if label}<span class="hint">{label}</span>{/if}
  <!-- no unit: the box draws none and a typed unit is refused -->
  <UnitField
    {value}
    unit={fieldUnit}
    {min}
    {max}
    {step}
    label={ariaLabel}
    {blurOnEnter}
    attrs={{ 'data-command': command }}
    class="value"
    onCommit={(v) => {
      if (v !== null) onCommit(v)
    }}
  />
</label>

<style>
  .number-field {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  .number-field:focus-within {
    border-color: var(--color-brand-400);
  }

  .hint {
    color: var(--color-ink-400);
  }

  .number-field :global(input.value) {
    width: var(--number-width);
    border: 0;
    padding-block: 0;
    padding-inline-start: 0;
    background-color: transparent;
    color: inherit;
    text-align: right;
    font-weight: 500;
    outline-style: none;
  }

  /* the unit's room comes on top of the number's width */
  .number-field :global(.gladoffice-unit-box-on > input.value) {
    width: calc(var(--number-width) + var(--unit-room, 1em) + 10px);
  }
</style>
