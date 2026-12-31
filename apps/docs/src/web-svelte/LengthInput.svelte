<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- A length in twips, shown as a number in the measurement-unit preference with the unit
     drawn inside the field (docs/spec/shell.md, Units inside number fields); a typed value
     with a unit (`1 in`, `36pt`, a localized unit word) converts. -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { clearTyped, markTyped } from '@gladoffice/ui/popover-dismiss'
  import { parseUnitChoice, parseUnitValue } from '@gladoffice/ui/units'
  import { createLengthMeasurement } from '../renderer/length-measurement.svelte'
  import { UNIT_STEP } from '../renderer/units'

  let {
    value,
    onCommit,
    min = 0,
    max,
    allowEmpty = false,
    live = false,
    onRetyped,
    placeholder,
    disabled,
    ariaLabel,
    className,
    autoFocus,
    onEnter,
    onFocus,
    onBlur,
    command,
    onChars,
  }: {
    /** a value typed in characters (`2ch`, a CJK word): the field switches to characters */
    onChars?: (chars: number) => void
    value: number | null
    onCommit: (twips: number | null) => void
    min?: number
    max?: number
    allowEmpty?: boolean
    /** commits every readable value while typing, and the value from before when what is left
     *  is none: only for a length nothing else in the dialog follows (shell.md, When a typed
     *  value applies) */
    live?: boolean
    /** the value shown was typed again: a mixed selection takes it, though it is no change */
    onRetyped?: () => void
    placeholder?: string
    disabled?: boolean
    ariaLabel?: string
    className?: string
    autoFocus?: boolean
    onEnter?: (event: KeyboardEvent) => void
    onFocus?: (event: FocusEvent) => void
    onBlur?: (event: FocusEvent) => void
    /** the field's command id (`data-command`), by which command search finds it */
    command?: string
  } = $props()
  const measure = createLengthMeasurement()
  /** twips from a typed `2.54`, `1 in`, `36pt`, a localized unit word…; null when unreadable
   *  (here, not in the measurement the ruler uses, so the unit words stay out of first open) */
  const parse = (text: string): number | null => {
    const typed = parseUnitValue(text, measure.unit)
    return typed === null ? null : measure.fromUnit(typed)
  }
  let input: HTMLInputElement
  let committed = untrack(() => value)
  let shown = untrack(() => (value === null ? '' : measure.number(value)))
  /** the twips `shown` stands for, exact: a live field typed back to `shown` goes back to it */
  let shownTwips = untrack(() => value)
  let typing = false
  let before: number | null = null
  const text = $derived(value === null ? '' : measure.number(value))

  $effect(() => {
    committed = value
  })
  $effect(() => {
    const formatted = text
    if (input && input.ownerDocument.activeElement !== input) {
      input.value = formatted
      shown = formatted
      shownTwips = value
    }
  })
  onMount(() => {
    if (autoFocus) input.focus({ preventScroll: true })
  })

  function emit(next: number | null) {
    if (next === committed) return
    committed = next
    onCommit(next)
  }
  function clamp(twips: number) {
    return Math.min(max ?? Infinity, Math.max(min, twips))
  }
  function isShown(raw: string) {
    return raw === shown || raw === (committed === null ? '' : measure.number(committed))
  }
  function format(next: number | null) {
    shown = next === null ? '' : measure.number(next)
    shownTwips = next
    input.value = shown
  }
  function commit() {
    const raw = input.value.trim()
    const typed = typing
    typing = false
    clearTyped(input)
    if (isShown(raw)) {
      format(committed)
      if (typed) onRetyped?.()
      return
    }
    if (raw === '' && allowEmpty) {
      emit(null)
      format(null)
      return
    }
    const chars = onChars ? parseUnitChoice(raw, measure.unit, ['ch']) : null
    if (chars?.unit === 'ch') {
      format(committed)
      onChars?.(chars.value)
      return
    }
    const parsed = raw === '' ? null : parse(raw)
    if (parsed === null) {
      if (live && typed) emit(before)
      format(committed)
      return
    }
    const next = clamp(parsed)
    format(next)
    // the same length written another way (`0pt`)
    if (typed && next === committed) onRetyped?.()
    emit(next)
  }
  function handleInput() {
    // iOS keeps the focus in the field when a button is pressed: the press leaves it first
    markTyped(input)
    if (!typing) before = committed
    typing = true
    if (!live || disabled) return
    const raw = input.value.trim()
    if (raw === shown) emit(shownTwips)
    else if (isShown(raw)) return
    else if (raw === '' && allowEmpty) emit(null)
    else if (raw !== '') {
      const parsed = parse(raw)
      if (parsed !== null) emit(clamp(parsed))
    }
  }
  function keydown(event: KeyboardEvent) {
    if (disabled || isComposing(event)) return
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
      onEnter?.(event)
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const raw = input.value.trim()
      const base = isShown(raw) ? (committed ?? 0) : (parse(raw) ?? committed ?? 0)
      const step = measure.fromUnit(UNIT_STEP[measure.unit]) * (event.key === 'ArrowUp' ? 1 : -1)
      const next = clamp(Math.round((base + step) / Math.abs(step)) * Math.abs(step))
      typing = false
      format(next)
      emit(next)
    }
  }
</script>

<UnitBox unit={measure.unit} class="len-box">
  {#snippet children(unitId)}
    <input
      bind:this={input}
      type="text"
      inputmode="decimal"
      autocomplete="off"
      class={className ? `len-input ${className}` : 'len-input'}
      value={untrack(() => shown)}
      {placeholder}
      {disabled}
      aria-label={ariaLabel}
      aria-describedby={unitId}
      data-command={command}
      data-unit={measure.unit}
      oninput={handleInput}
      onkeydown={keydown}
      onfocus={onFocus}
      onfocusout={(event) => {
        if (!disabled) commit()
        onBlur?.(event)
      }}
    />
  {/snippet}
</UnitBox>
