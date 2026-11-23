<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A value with a slider, as Photoshop's Opacity (docs/spec/shell.md, Editor families ›
     Slider field): a number field with a small arrow that opens a horizontal slider under it.
     The field takes a typed value (an empty, half-typed or out-of-range one changes nothing
     until Enter or leaving the field clamps it) and steps with ArrowUp/ArrowDown; the arrow
     or Alt+ArrowDown opens the slider, which has the focus; Escape closes it and refocuses
     the field without reaching a dialog around it. `oninput` follows every change live,
     `onchange` comes once when a drag, a typed value or a step is done. -->
<script lang="ts">
  import { dropdownOf } from '../menu-position'
  import { closeOnEscape, installPopoverDismiss } from '../popover-dismiss'

  type Attrs = Record<string, string | number | boolean | undefined>

  let {
    value = $bindable(0),
    min,
    max,
    step = 1,
    unit = '',
    label,
    hideLabel = false,
    disabled = false,
    mixed = false,
    oninput,
    onchange,
    fieldAttrs = {},
    sliderAttrs = {},
    class: className = '',
    fieldClass = '',
  }: {
    value?: number
    min: number
    max: number
    step?: number
    /** shown after the number (%, px, °); not translated */
    unit?: string
    /** the visible label, and the field's and slider's accessible name */
    label: string
    /** keeps the label as the accessible name only */
    hideLabel?: boolean
    disabled?: boolean
    /** the values it stands for differ (a text's selected characters): the field shows empty until a value is set */
    mixed?: boolean
    /** every change, live (typing, the slider moving, a step) */
    oninput?: (value: number) => void
    /** a change that is done: a drag released, a typed value committed, a step */
    onchange?: (value: number) => void
    /** attributes of the number field (data attributes for tests) */
    fieldAttrs?: Attrs
    /** attributes of the slider */
    sliderAttrs?: Attrs
    class?: string
    /** classes of the number field (an editor's own field look) */
    fieldClass?: string
  } = $props()

  const uid = $props.id()
  let open = $state(false)
  let wrap: HTMLSpanElement | undefined = $state()
  let box: HTMLSpanElement | undefined = $state()
  let field: HTMLInputElement | undefined = $state()

  const decimals = $derived((String(step).split('.')[1] ?? '').length)
  const round = (n: number): number => Number(n.toFixed(decimals))
  const shown = $derived(String(round(value)))
  const clamp = (n: number): number => Math.min(max, Math.max(min, n))

  /** the number typed in the field, or null for an empty or half-typed one */
  function parsed(input: HTMLInputElement): number | null {
    const text = input.value.trim()
    const n = Number(text)
    return text !== '' && Number.isFinite(n) ? round(n) : null
  }
  function set(n: number): void {
    if (n === value) return
    value = n
    oninput?.(n)
  }
  function typed(event: Event & { currentTarget: HTMLInputElement }): void {
    const n = parsed(event.currentTarget)
    if (n !== null && n >= min && n <= max) set(n)
  }
  function committed(event: Event & { currentTarget: HTMLInputElement }): void {
    const n = parsed(event.currentTarget)
    if (n !== null) {
      set(clamp(n))
      onchange?.(value)
    }
    event.currentTarget.value = mixed ? '' : shown
  }
  function close(refocus = false): void {
    open = false
    if (refocus) field?.focus()
  }
  function fieldKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' && event.altKey && !disabled) {
      event.preventDefault()
      open = true
    }
  }
  function sliderKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return
    event.preventDefault()
    close(true)
  }

  $effect(() => {
    if (!open) return
    return installPopoverDismiss(() => close(), { inside: () => [wrap] })
  })
  $effect(() => {
    if (open && wrap) return closeOnEscape(wrap, () => close(true))
  })
  /** the slider takes the focus when it opens */
  const focusOnOpen = (node: HTMLElement) => node.focus()
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
  bind:this={wrap}
  class="gladoffice-slider-field {className}"
  onfocusout={(event) => {
    if (open && !wrap?.contains(event.relatedTarget as Node | null)) close()
  }}
>
  {#if !hideLabel}<label for="{uid}-field">{label}</label>{/if}
  <span bind:this={box} class="gladoffice-slider-box">
    <input
      bind:this={field}
      id="{uid}-field"
      type="number"
      class="gladoffice-slider-input {fieldClass}"
      {min}
      {max}
      {step}
      {disabled}
      value={mixed ? '' : shown}
      aria-label={label}
      oninput={typed}
      onchange={committed}
      onkeydown={fieldKey}
      {...fieldAttrs}
    />{#if unit}<span class="gladoffice-slider-unit" aria-hidden="true">{unit}</span>{/if}<button
      type="button"
      class="gladoffice-slider-arrow"
      tabindex="-1"
      {disabled}
      aria-label={label}
      aria-expanded={open}
      aria-controls={open ? `${uid}-pop` : undefined}
      onclick={() => (open = !open)}
    >
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M5.5 9.25 12 15.75l6.5-6.5"
          stroke="currentColor"
          stroke-width="2.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
  </span>
  {#if open}
    <div id="{uid}-pop" class="gladoffice-slider-pop" {@attach dropdownOf(box)}>
      <input
        type="range"
        {min}
        {max}
        {step}
        value={round(value)}
        aria-label={label}
        oninput={(event) => set(round(Number(event.currentTarget.value)))}
        onchange={() => onchange?.(value)}
        onkeydown={sliderKey}
        {@attach focusOnOpen}
        {...sliderAttrs}
      />
    </div>
  {/if}
</span>

<style>
  .gladoffice-slider-field {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .gladoffice-slider-box {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .gladoffice-slider-input {
    width: var(--slider-field-width, 4.5em);
    font-variant-numeric: tabular-nums;
  }
  .gladoffice-slider-unit {
    color: var(--text-secondary);
  }
  .gladoffice-slider-box .gladoffice-slider-arrow {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 16px;
    min-width: 16px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm, 4px);
    background: none;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .gladoffice-slider-box .gladoffice-slider-arrow:hover:not(:disabled),
  .gladoffice-slider-box .gladoffice-slider-arrow[aria-expanded='true'] {
    background: var(--hover);
    color: var(--text);
  }
  .gladoffice-slider-pop {
    z-index: 1000;
    box-sizing: border-box;
    min-width: 160px;
    padding: 6px 10px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 8px);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .gladoffice-slider-pop input {
    display: block;
    width: 100%;
    height: 24px;
    margin: 0;
    cursor: pointer;
  }
  @media (pointer: coarse) {
    .gladoffice-slider-box .gladoffice-slider-arrow {
      width: 32px;
      min-width: 32px;
      height: 44px;
    }
    .gladoffice-slider-pop input {
      height: 44px;
    }
  }
</style>
