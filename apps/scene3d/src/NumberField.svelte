<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'

  /**
   * A number field that accepts dragging (docs/spec/scene3d.md, Properties): drag its label
   * sideways to change the value (one undo step for the whole drag), or type a value and
   * press Enter. With `slider`, a range slider from `min` to `max` comes before it.
   */
  let {
    label,
    value,
    step = 0.1,
    min = -Infinity,
    max = Infinity,
    slider = false,
    integer = false,
    digits,
    unit,
    onChange,
    onEnd,
  }: {
    label: string
    value: number
    step?: number
    min?: number
    max?: number
    slider?: boolean
    integer?: boolean
    /** decimals shown (the value itself keeps its own); by default at least two */
    digits?: number
    /** drawn inside the field, never in the label (docs/spec/shell.md, Units inside number fields) */
    unit?: '°'
    /** `drag`: a value along a drag, which `onEnd` closes */
    onChange: (value: number, drag: boolean) => void
    onEnd: () => void
  } = $props()

  const id = $props.id()
  const decimals = $derived(Math.max(0, Math.min(6, -Math.floor(Math.log10(step)))))
  const clamp = (v: number) => {
    const stepped = integer ? Math.round(v) : Math.round(v / step) * step
    return Number(Math.min(max, Math.max(min, stepped)).toFixed(integer ? 0 : decimals))
  }
  const shown = $derived(Number(value.toFixed(integer ? 0 : (digits ?? Math.max(decimals, 2)))))

  let drag: { x: number; start: number; moved: boolean } | null = null
  function pointerdown(event: PointerEvent) {
    if (event.button !== 0) return
    drag = { x: event.clientX, start: value, moved: false }
    ;(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId)
  }
  function pointermove(event: PointerEvent) {
    if (!drag) return
    const dx = event.clientX - drag.x
    if (!drag.moved && Math.abs(dx) < 3) return
    drag.moved = true
    // a pixel is a step; Shift is ten times finer
    onChange(clamp(drag.start + dx * step * (event.shiftKey ? 0.1 : 1)), true)
  }
  function pointerup() {
    if (drag?.moved) onEnd()
    drag = null
  }

  function commit(input: HTMLInputElement) {
    // the number as shown, not edited: the value keeps its full precision
    if (input.value === String(shown)) return
    const v = Number(input.value)
    if (input.value.trim() === '' || !Number.isFinite(v)) {
      input.value = String(shown)
      return
    }
    // typed: within the limits only, not rounded to the drag step (0.25 m stays 0.25)
    const typed = Math.min(max, Math.max(min, integer ? Math.round(v) : v))
    if (typed !== value) onChange(typed, false)
  }
</script>

<div class="s3-number">
  <label
    for={id}
    class="s3-scrub"
    title={label}
    onpointerdown={pointerdown}
    onpointermove={pointermove}
    onpointerup={pointerup}
    onpointercancel={pointerup}>{label}</label
  >
  {#if slider && Number.isFinite(min) && Number.isFinite(max)}
    <input
      type="range"
      class="s3-slider"
      aria-label={label}
      {min}
      {max}
      step={integer ? 1 : step}
      {value}
      oninput={(event) => onChange(clamp(Number(event.currentTarget.value)), true)}
      onchange={() => onEnd()}
    />
  {/if}
  {#if unit}
    <UnitBox {unit} class="s3-unit">
      {#snippet children(unitId)}{@render field(unitId)}{/snippet}
    </UnitBox>
  {:else}
    {@render field(undefined)}
  {/if}
</div>

{#snippet field(unitId: string | undefined)}
  <input
    {id}
    type="number"
    class="s3-input"
    aria-describedby={unitId}
    step={integer ? 1 : step}
    min={Number.isFinite(min) ? min : undefined}
    max={Number.isFinite(max) ? max : undefined}
    value={shown}
    onchange={(event) => commit(event.currentTarget)}
    onkeydown={(event) => {
      if (event.key === 'Enter') commit(event.currentTarget)
    }}
  />
{/snippet}

<style>
  .s3-number {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .s3-scrub {
    flex: none;
    min-width: 16px;
    color: var(--text-secondary);
    cursor: ew-resize;
    user-select: none;
    touch-action: none;
  }
  .s3-slider {
    flex: 1;
    min-width: 60px;
    /* the thumb is drawn as before; the hit area is 24 px high */
    height: 24px;
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .s3-input {
    flex: 1;
    width: 100%;
    min-width: 48px;
    max-width: 90px;
    box-sizing: border-box;
    min-height: 28px;
    padding: 2px 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-variant-numeric: tabular-nums;
  }
  /* the box around a field with a unit takes the field's place in the row */
  :global(.s3-unit) {
    flex: 1;
    min-width: 48px;
    max-width: 90px;
  }
  /* the browser's spin buttons would cover the unit; the arrow keys and the drag still step */
  :global(.s3-unit) .s3-input {
    -moz-appearance: textfield;
    appearance: textfield;
  }
  :global(.s3-unit) .s3-input::-webkit-inner-spin-button {
    appearance: none;
  }
  .s3-input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
</style>
