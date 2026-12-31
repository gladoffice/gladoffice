// SPDX-License-Identifier: Apache-2.0
import { isComposing } from '@gladoffice/ui/composing'
import { clearTyped, markTyped } from '@gladoffice/ui/popover-dismiss'
import { parseUnitValue, type Unit } from '@gladoffice/ui/units'

/**
 * A plain text field inside `UnitBox` that takes a typed unit (docs/spec/shell.md, Units
 * inside number fields): before the field's own `onchange` (delegated, so it runs after this
 * listener) or Enter reads it, `500ms` in an s field becomes `0.5`. Text that is no value in
 * `unit` goes back to what the field showed and reaches no handler; an empty field passes
 * (it clears a value), and with `mayBeEmpty` is itself what the field shows from then on. A press outside applies the text and Escape drops it, as in the shared
 * number field (shell.md, When a typed value applies). ArrowUp and ArrowDown step by the `step` attribute, within `min` and
 * `max`, as a number field's arrows did, each step a change.
 */
export function typedUnit(unit: Unit | '', mayBeEmpty = false) {
  return (input: HTMLInputElement) => {
    let shown = input.value
    let emptied = false
    const bound = (name: string, fallback: number) => {
      const value = Number(input.getAttribute(name) ?? NaN)
      return Number.isFinite(value) ? value : fallback
    }
    const read = (event: Event): void => {
      if (input.value.trim() === '') return void (emptied = mayBeEmpty)
      const value = parseUnitValue(input.value, unit)
      if (value === null) {
        input.value = shown
        event.stopImmediatePropagation()
      } else input.value = shown = String(value)
    }
    const key = (event: KeyboardEvent): void => {
      if (isComposing(event)) return
      if (event.key === 'Enter') {
        clearTyped(input)
        return read(event)
      }
      if (event.key === 'Escape' && input.dataset.typed !== undefined) {
        event.stopPropagation()
        input.value = shown
        return clearTyped(input)
      }
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      event.preventDefault()
      const step = bound('step', 1) * (event.key === 'ArrowUp' ? 1 : -1)
      const base = parseUnitValue(input.value, unit) ?? 0
      const next = Number((base + step).toFixed(6))
      input.value = String(
        Math.min(bound('max', Infinity), Math.max(bound('min', -Infinity), next)),
      )
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const focus = (): void => void (shown = input.value)
    // read as the next typing starts: the field's handler may have put a value back
    const typing = (): void => {
      if (emptied) shown = input.value
      emptied = false
    }
    const typed = (): void => markTyped(input, true)
    const done = (): void => clearTyped(input)
    input.addEventListener('focus', focus)
    input.addEventListener('beforeinput', typing)
    input.addEventListener('input', typed)
    input.addEventListener('blur', done)
    input.addEventListener('change', read)
    input.addEventListener('keydown', key)
    return () => {
      input.removeEventListener('focus', focus)
      input.removeEventListener('beforeinput', typing)
      input.removeEventListener('input', typed)
      input.removeEventListener('blur', done)
      input.removeEventListener('change', read)
      input.removeEventListener('keydown', key)
    }
  }
}
