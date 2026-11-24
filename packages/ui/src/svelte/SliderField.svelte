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
  let slider: HTMLInputElement | undefined = $state()
  let pop: HTMLDivElement | undefined = $state()
  /** the unit's drawn width: the number's room ends before it */
  let unitWidth = $state(0)
  /** a press is going on inside: WebKit moves the focus to the body for a press on the slider */
  let pressing = false
  /** the last press on the arrow was a finger: it takes no focus, so no on-screen keyboard rises */
  let touch = false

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
  function show(): void {
    if (!disabled) open = true
  }
  /** hides the slider; a focus in it goes back to the number */
  function hide(): void {
    if (pop?.contains(document.activeElement)) field?.focus()
    open = false
  }
  function fieldKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' && event.altKey && !disabled) {
      event.preventDefault()
      open = true
      flushSync()
      slider?.focus()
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
  /** the unit's width, again when it changes (a font loading) */
  function measure(node: HTMLElement): (() => void) | void {
    const read = (): void => void (unitWidth = node.offsetWidth)
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(node)
    return () => observer.disconnect()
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

<!-- svelte-ignore a11y_no_static_element_interactions -->
<span
  bind:this={wrap}
  class="gladoffice-slider-field {className}"
  onpointerdowncapture={pressed}
  onfocusin={(event) => {
    if (outside(event.relatedTarget)) show()
  }}
  onfocusout={(event) => {
    if (open && !pressing && outside(event.relatedTarget)) open = false
  }}
>
  {#if !hideLabel}<label for="{uid}-field">{label}</label>{/if}
  <span bind:this={box} class="gladoffice-slider-box" class:gladoffice-slider-has-unit={!!unit}>
    <input
      bind:this={field}
      id="{uid}-field"
      type="number"
      class="gladoffice-slider-input {fieldClass}"
      style:--slider-unit-room={unit ? `${unitWidth}px` : undefined}
      {min}
      {max}
      {step}
      {disabled}
      value={mixed ? '' : shown}
      aria-label={label}
      oninput={typed}
      onchange={committed}
      onkeydown={fieldKey}
      onpointerdown={show}
      {...fieldAttrs}
    />{#if unit}<span class="gladoffice-slider-unit" aria-hidden="true" {@attach measure}>{unit}</span>{/if}
  </span><button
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
    <div bind:this={pop} id="{uid}-pop" class="gladoffice-slider-pop" {@attach dropdownOf(box)}>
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
  /* the unit lies over the field's end and takes no pointer: a press there lands in the
     number, which ends right before it */
  .gladoffice-slider-has-unit .gladoffice-slider-input {
    padding-inline: 4px calc(var(--slider-unit-room, 1em) + 10px);
    text-align: end;
  }
  .gladoffice-slider-unit {
    position: absolute;
    inset-inline-end: 8px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-secondary);
    pointer-events: none;
    user-select: none;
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
