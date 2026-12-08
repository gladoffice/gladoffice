<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A number field with its unit inside (docs/spec/shell.md, UI consistency › Units inside
     number fields). The value is in `unit`; a typed value with a unit (`16px`, `0.5cm`, `12磅`)
     converts to it. Enter or leaving the field commits a readable value, clamped to the range
     (an unreadable one goes back to the value); Escape goes back to the value; ArrowUp and
     ArrowDown step it. `oninput` follows readable values live while typing, and gets the value
     from before the typing back when the edit ends unreadable (`12em`) or with Escape. -->
<script lang="ts">
  import { formatUnitValue, parseUnitValue, type Unit } from '../units'
  import UnitBox from './UnitBox.svelte'

  type Attrs = Record<string, string | number | boolean | undefined>

  let {
    value,
    unit,
    onCommit,
    oninput,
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
  }: {
    /** the value in `unit`; null shows an empty field (no value, or a mixed selection) */
    value: number | null
    /** the unit drawn inside; '' draws none and takes a bare number only */
    unit: Unit | ''
    /** a committed value (null only with `allowEmpty`, for an emptied field) */
    onCommit: (value: number | null) => void
    /** every readable value while typing */
    oninput?: (value: number) => void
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

  /** the value before this edit sent its first live value; undefined while none was sent */
  let before: number | null | undefined

  /** a live field goes back to the value it had before the typing */
  function revert(): void {
    const sent = before
    before = undefined
    if (sent === null && allowEmpty) onCommit(null)
    else if (sent != null) oninput?.(sent)
  }

  function commit(): void {
    const raw = text?.trim()
    text = null
    if (raw === undefined || raw === shown) return void (before = undefined)
    const n = raw === '' ? null : parseUnitValue(raw, unit)
    if (raw === '' && allowEmpty) onCommit(null)
    else if (n !== null) onCommit(clamp(n))
    else return revert()
    before = undefined
  }
  function keydown(event: KeyboardEvent & { currentTarget: HTMLInputElement }): void {
    if (disabled || event.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (blurOnEnter) event.currentTarget.blur()
      else commit()
      onEnter?.(event)
    } else if (event.key === 'Escape' && text !== null) {
      event.preventDefault()
      event.stopPropagation()
      text = null
      revert()
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const base = (text === null ? null : parseUnitValue(text, unit)) ?? value ?? 0
      const next = clamp(Number((base + (event.key === 'ArrowUp' ? step : -step)).toFixed(6)))
      text = null
      before = undefined
      onCommit(next)
    }
  }
</script>

<UnitBox {unit} class={boxClass}>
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
        text = event.currentTarget.value
        const n = parseUnitValue(text, unit)
        if (oninput && n !== null && n >= min && n <= max) {
          if (before === undefined) before = value
          oninput(n)
        }
      }}
      onkeydown={keydown}
      onblur={commit}
      {...attrs}
      aria-describedby={[unitId, attrs['aria-describedby']].filter(Boolean).join(' ') || undefined}
    />
  {/snippet}
</UnitBox>
