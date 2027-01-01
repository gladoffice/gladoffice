<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A value with a slider, as Photoshop's Opacity (docs/spec/shell.md, Editor families ›
     Slider field): a number field, its unit inside the box, with a small arrow; the slider
     shows in a popover under it while the focus is in the component, never taking the focus.
     The field takes a typed value (an empty, half-typed or out-of-range one changes nothing
     until Enter or leaving the field clamps it) and steps with ArrowUp/ArrowDown;
     Alt+ArrowDown moves the focus into the slider; Escape hides it and keeps the focus in the
     number without reaching a dialog around it. `oninput` follows every change live,
     `onchange` comes once when a drag, a typed value or a step is done. -->
<script lang="ts">
  import { flushSync } from 'svelte'
  import { dropdownOf } from '../menu-position'
  import { closeOnEscape, installPopoverDismiss, markTyped } from '../popover-dismiss'
  import { parseUnitValue, type Unit } from '../units'
  import { isComposing } from '../composing'
  import UnitBox from './UnitBox.svelte'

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
    /** shown inside the field after the number (%, px, °); the same in every language */
    unit?: Unit | ''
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
  let slider: HTMLInputElement | undefined = $state()
  let pop: HTMLDivElement | undefined = $state()
  /** a press is going on inside: WebKit moves the focus to the body for a press on the slider */
  let pressing = false
  /** the last press on the arrow was a finger: it takes no focus, so no on-screen keyboard rises */
  let touch = false

  const decimals = $derived((String(step).split('.')[1] ?? '').length)
  const round = (n: number): number => Number(n.toFixed(decimals))
  const shown = $derived(String(round(value)))
  const clamp = (n: number): number => Math.min(max, Math.max(min, n))
  /** the value before typing set it live (NaN: a mixed one, which no single value restores):
   *  an unreadable commit (`40em`) goes back to it */
  let before: number | undefined

  /** the number typed in the field (with a unit, converted to the field's), or null for an
   *  empty or half-typed one */
  function parsed(input: HTMLInputElement): number | null {
    const n = parseUnitValue(input.value, unit)
    return n === null ? null : round(n)
  }
  function set(n: number): void {
    if (!mixed && n === value) return
    value = n
    oninput?.(n)
  }
  function typed(event: Event & { currentTarget: HTMLInputElement }): void {
    markTyped(event.currentTarget)
    // a value the step would round (`1.5` on the way to `1.5in`) waits for the commit, so the
    // field never rewrites what is being typed
    const n = parseUnitValue(event.currentTarget.value, unit)
    if (n !== null && n === round(n) && n >= min && n <= max) {
      before ??= mixed ? NaN : value
      set(n)
    }
  }
  function committed(event: Event & { currentTarget: HTMLInputElement }): void {
    const n = parsed(event.currentTarget)
    if (n !== null) {
      set(clamp(n))
      onchange?.(value)
    } else if (before !== undefined && !Number.isNaN(before)) set(before)
    before = undefined
    event.currentTarget.value = mixed ? '' : shown
  }
  function show(): void {
    if (!disabled) open = true
  }
  /** hides the slider; a focus in it goes back to the number */
  function hide(): void {
    if (pop?.contains(document.activeElement)) field?.focus()
    open = false
  }
  function fieldKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }): void {
    if (disabled || isComposing(event)) return
    if (event.key === 'ArrowDown' && event.altKey) {
      event.preventDefault()
      open = true
      flushSync()
      slider?.focus()
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      // a text field (it takes `16px`): the arrows step it by `step`
      event.preventDefault()
      const base = parsed(event.currentTarget) ?? value
      set(clamp(round(base + (event.key === 'ArrowUp' ? step : -step))))
      before = undefined
      onchange?.(value)
      event.currentTarget.value = mixed ? '' : shown
    }
  }
  function sliderKey(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return
    event.preventDefault()
    field?.focus()
  }
  function arrowPress(): void {
    if (disabled) return
    if (open) return hide()
    if (!touch) field?.focus()
    open = true
  }
  function release(): void {
    pressing = false
    window.removeEventListener('pointerup', release, true)
    window.removeEventListener('pointercancel', release, true)
  }
  function pressed(): void {
    pressing = true
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
  }
  const outside = (node: EventTarget | null): boolean => !wrap?.contains(node as Node | null)

  $effect(() => {
    if (disabled) open = false
  })
  $effect(() => {
    if (!open) return
    return installPopoverDismiss(() => (open = false), { inside: () => [wrap] })
  })
  $effect(() => {
    if (open && wrap) return closeOnEscape(wrap, hide)
  })
  $effect(() => release)
</script>

<!-- the handlers follow the focus and presses of the controls inside -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
  bind:this={wrap}
  class="gladoffice-slider-field {className}"
  data-typed-area
  onpointerdowncapture={pressed}
  onfocusin={(event) => {
    if (outside(event.relatedTarget)) show()
  }}
  onfocusout={(event) => {
    if (open && !pressing && outside(event.relatedTarget)) open = false
  }}
>
  {#if !hideLabel}<label for="{uid}-field">{label}</label>{/if}
  <span bind:this={box} class="gladoffice-slider-box" class:gladoffice-slider-has-unit={!!unit}
    ><UnitBox {unit}
      >{#snippet children(unitId)}<input
          bind:this={field}
          id="{uid}-field"
          type="text"
          inputmode="decimal"
          autocomplete="off"
          class="gladoffice-slider-input {fieldClass}"
          {disabled}
          value={mixed ? '' : shown}
          aria-label={label}
          oninput={typed}
          onchange={committed}
          onblur={(event) => {
            // WebKit fires no change for a typed value the field rewrote live (`2,5` as 2.5)
            if (before !== undefined && before !== value) committed(event)
            before = undefined
          }}
          onkeydown={fieldKey}
          onpointerdown={show}
          {...fieldAttrs}
          aria-describedby={[unitId, fieldAttrs['aria-describedby']].filter(Boolean).join(' ') ||
            undefined}
        />{/snippet}</UnitBox
    ></span
  ><button
    type="button"
    class="gladoffice-slider-arrow"
    tabindex="-1"
    {disabled}
    aria-label={label}
    aria-expanded={open}
    aria-controls={open ? `${uid}-pop` : undefined}
    onpointerdown={(event) => {
      // the press keeps the focus where it is; the click decides (arrowPress)
      event.preventDefault()
      touch = event.pointerType === 'touch'
    }}
    onclick={arrowPress}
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
  {#if open}
    <div
      bind:this={pop}
      id="{uid}-pop"
      class="gladoffice-slider-pop"
      {@attach dropdownOf(box, () =>
        wrap?.closest('[role="dialog"]')?.querySelector('.gladoffice-dialog-actions'),
      )}
    >
      <input
        bind:this={slider}
        type="range"
        tabindex="-1"
        {min}
        {max}
        {step}
        value={round(value)}
        aria-label={label}
        oninput={(event) => set(round(Number(event.currentTarget.value)))}
        onchange={() => onchange?.(value)}
        onkeydown={sliderKey}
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
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .gladoffice-slider-input {
    width: var(--slider-field-width, 4.5em);
    font-variant-numeric: tabular-nums;
  }
  /* with a unit the number ends right before it (UnitBox lays it over the field's end) */
  .gladoffice-slider-has-unit .gladoffice-slider-input {
    padding-inline-start: 4px;
    text-align: end;
  }
  .gladoffice-slider-field .gladoffice-slider-arrow {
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
  .gladoffice-slider-field .gladoffice-slider-arrow:hover:not(:disabled),
  .gladoffice-slider-field .gladoffice-slider-arrow[aria-expanded='true'] {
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
    .gladoffice-slider-field .gladoffice-slider-arrow {
      width: 32px;
      min-width: 32px;
      height: 44px;
    }
    .gladoffice-slider-pop input {
      height: 44px;
    }
  }
</style>
