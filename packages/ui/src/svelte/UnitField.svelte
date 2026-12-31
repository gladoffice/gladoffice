<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A number field with its unit inside (docs/spec/shell.md, UI consistency › Units inside
     number fields). The value is in `unit`; a typed value with a unit (`16px`, `0.5cm`, `12磅`)
     converts to it. Enter, a press outside or leaving the field commits a readable value,
     clamped to the range (an unreadable one goes back to the value); Escape goes back to the
     value; ArrowUp and ArrowDown step it (shell.md, When a typed value applies). `oninput`
     follows readable values live while typing. -->
<script lang="ts">
  import { clearTyped, markTyped } from '../popover-dismiss'
  import { formatUnitValue, parseUnitChoice, parseUnitValue, unitLabel, type Unit } from '../units'
  import { isComposing } from '../composing'
  import UnitBox from './UnitBox.svelte'

  type Attrs = Record<string, string | number | boolean | undefined>

  let {
    value,
    unit,
    target,
    onCommit,
    oninput,
    onRetyped,
    min = -Infinity,
    max = Infinity,
    step = 1,
    decimals = 2,
    label,
    disabled = false,
    placeholder,
    allowEmpty = false,
    blurOnEnter = false,
    onEnter,
    autofocus = false,
    attrs = {},
    class: className = '',
    boxClass = '',
    lang = 'en',
    switchTo = [],
    onSwitch,
  }: {
    /** the UI language: the unit's label for ch and line (units.ts, unitLabel) */
    lang?: string
    /** units a typed value may switch the field to (Docs' characters and lines) */
    switchTo?: readonly Unit[]
    /** a value typed in one of `switchTo`, or in the field's unit when it was switched */
    onSwitch?: (value: number, unit: Unit) => void
    /** the value in `unit`; null shows an empty field (no value, or a mixed selection) */
    value: number | null
    /** the unit drawn inside; '' draws none and takes a bare number only */
    unit: Unit | ''
    /** what the value belongs to (the selection's ids): when it changes while text waits, by
     *  an undo or the AI, the text is dropped, never applied to the new one */
    target?: unknown
    /** a committed value (null only with `allowEmpty`, for an emptied field) */
    onCommit: (value: number | null) => void
    /** every readable value while typing, and the value from before when the typing is dropped */
    oninput?: (value: number) => void
    /** the value shown was typed again: a mixed selection takes it, though it is no change */
    onRetyped?: () => void
    min?: number
    max?: number
    step?: number
    /** the most decimal places shown */
    decimals?: number
    /** the field's accessible name */
    label?: string
    disabled?: boolean
    placeholder?: string
    /** an emptied field commits null rather than going back to the value */
    allowEmpty?: boolean
    /** Enter commits by leaving the field, so the next Ctrl+Z undoes the edit in the editor */
    blurOnEnter?: boolean
    onEnter?: (event: KeyboardEvent) => void
    autofocus?: boolean
    /** more attributes of the field (data-command, data attributes for tests) */
    attrs?: Attrs
    /** classes of the field (an editor's own field look) */
    class?: string
    /** classes of the box around the field and its unit */
    boxClass?: string
  } = $props()

  /** what the user is typing; null shows the value */
  let text = $state<string | null>(null)
  /** the `target` and the value when the typing started */
  let typedFor: unknown
  let before: number | null = null
  let field: HTMLInputElement | undefined = $state()
  const shown = $derived(value === null ? '' : formatUnitValue(value, decimals))
  const clamp = (n: number): number => Math.min(max, Math.max(min, n))

  $effect(() => {
    if (autofocus) field?.focus({ preventScroll: true })
  })
  // Written here, not as `value=`: Svelte skips a `value` equal to the last one it set, so a
  // field typed to 250 and reset before the store sent 250 would keep showing the old value.
  $effect(() => {
    if (field && text === null) field.value = shown
  })

  /** ends the typing: what was typed, or null for nothing or another target's */
  function take(): string | null {
    const raw = target === typedFor ? text : null
    text = null
    clearTyped(field)
    return raw
  }
  /** takes back what `oninput` followed; an empty field's null only where it may be empty */
  function restore(): void {
    if (!oninput || value === before) return
    if (before !== null) oninput(before)
    else if (allowEmpty) onCommit(null)
  }
  function commit(): void {
    const raw = take()
    if (raw === null) return
    if (raw.trim() === shown) return onRetyped?.()
    if (raw.trim() === '' && allowEmpty) return onCommit(null)
    if (unit && onSwitch) {
      const choice = parseUnitChoice(raw, unit, switchTo)
      if (choice && choice.unit !== unit) return onSwitch(choice.value, choice.unit)
    }
    const n = parseUnitValue(raw, unit)
    if (n === null) restore()
    else onCommit(clamp(n))
  }
  function keydown(event: KeyboardEvent & { currentTarget: HTMLInputElement }): void {
    if (disabled || isComposing(event)) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (blurOnEnter) event.currentTarget.blur()
      else commit()
      onEnter?.(event)
    } else if (event.key === 'Escape' && text !== null) {
      event.preventDefault()
      event.stopPropagation()
      if (take() !== null) restore()
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const raw = take()
      const base = (raw === null ? value : (parseUnitValue(raw, unit) ?? before)) ?? 0
      onCommit(clamp(Number((base + (event.key === 'ArrowUp' ? step : -step)).toFixed(6))))
    }
  }
</script>

<UnitBox unit={unitLabel(unit, lang)} class={boxClass}>
  {#snippet children(unitId)}
    <input
      bind:this={field}
      type="text"
      inputmode="decimal"
      autocomplete="off"
      class={className}
      aria-label={label}
      {placeholder}
      {disabled}
      data-unit={unit}
      oninput={(event) => {
        if (text === null) {
          typedFor = target
          before = value
        }
        markTyped(event.currentTarget, true)
        text = event.currentTarget.value
        const n = parseUnitValue(text, unit)
        if (oninput && n !== null && n >= min && n <= max) oninput(n)
      }}
      onkeydown={keydown}
      onblur={commit}
      {...attrs}
      aria-describedby={[unitId, attrs['aria-describedby']].filter(Boolean).join(' ') || undefined}
    />
  {/snippet}
</UnitBox>
