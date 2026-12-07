<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { createLengthMeasurement } from '../renderer/length-measurement.svelte'
  import { UNIT_STEP } from '../renderer/units'

  let {
    value,
    onCommit,
    min = 0,
    max,
    allowEmpty = false,
    live = false,
    placeholder,
    disabled,
    ariaLabel,
    className,
    autoFocus,
    onEnter,
    onFocus,
    onBlur,
    lang,
    command,
  }: {
    value: number | null
    onCommit: (twips: number | null) => void
    min?: number
    max?: number
    allowEmpty?: boolean
    live?: boolean
    placeholder?: string
    disabled?: boolean
    ariaLabel?: string
    className?: string
    autoFocus?: boolean
    onEnter?: (event: KeyboardEvent) => void
    onFocus?: (event: FocusEvent) => void
    onBlur?: (event: FocusEvent) => void
    lang: Lang
    /** the field's command id (`data-command`), by which command search finds it */
    command?: string
  } = $props()
  const measure = createLengthMeasurement(() => lang)
  let input: HTMLInputElement
  let committed = untrack(() => value)
  let shown = untrack(() => (value === null ? '' : measure.format(value)))
  const text = $derived(value === null ? '' : measure.format(value))

  $effect(() => {
    committed = value
  })
  $effect(() => {
    const formatted = text
    if (input && input.ownerDocument.activeElement !== input) {
      input.value = formatted
      shown = formatted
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
    return raw === shown || raw === (committed === null ? '' : measure.format(committed))
  }
  function format(next: number | null) {
    shown = next === null ? '' : measure.format(next)
    input.value = shown
  }
  function commit() {
    const raw = input.value.trim()
    if (isShown(raw)) {
      format(committed)
      return
    }
    if (raw === '' && allowEmpty) {
      emit(null)
      format(null)
      return
    }
    const parsed = raw === '' ? null : measure.parse(raw)
    if (parsed === null) {
      format(committed)
      return
    }
    const next = clamp(parsed)
    format(next)
    emit(next)
  }
  function handleInput() {
    if (!live || disabled) return
    const raw = input.value.trim()
    if (isShown(raw)) return
    if (raw === '' && allowEmpty) emit(null)
    else if (raw !== '') {
      const parsed = measure.parse(raw)
      if (parsed !== null) emit(clamp(parsed))
    }
  }
  function keydown(event: KeyboardEvent) {
    if (disabled || event.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      commit()
      onEnter?.(event)
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const raw = input.value.trim()
      const base = isShown(raw) ? (committed ?? 0) : (measure.parse(raw) ?? committed ?? 0)
      const step = measure.fromUnit(UNIT_STEP[measure.unit]) * (event.key === 'ArrowUp' ? 1 : -1)
      const next = clamp(Math.round((base + step) / Math.abs(step)) * Math.abs(step))
      format(next)
      emit(next)
    }
  }
</script>

<input
  bind:this={input}
  type="text"
  inputmode="decimal"
  class={className ? `len-input ${className}` : 'len-input'}
  value={untrack(() => shown)}
  {placeholder}
  {disabled}
  aria-label={ariaLabel}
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
