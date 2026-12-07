<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A timeline number field, its unit inside (shell.md, UI consistency › Units inside number
     fields): a value typed with a unit (`500ms` into seconds) converts to the field's. -->
<script lang="ts">
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { parseUnitValue, type Unit } from '@gladoffice/ui/units'

  let {
    label,
    value,
    step,
    min,
    max,
    clampBelow = false,
    unit,
    word = '',
    onCommit,
  }: {
    label: string
    value: number
    step: number
    min: number
    /** a larger typed value commits as this one */
    max?: number
    /** a smaller typed value commits as `min` (otherwise the field restores its value) */
    clampBelow?: boolean
    /** the field's unit, shown inside it; a value typed with another time unit converts */
    unit?: Unit
    /** without a unit, what is counted (fps, frames), shown inside the field */
    word?: string
    /** may return the value it stored (rounded, clamped), which the field then shows */
    onCommit(value: number): number | void
  } = $props()

  // Writable: the typed draft until it is committed or the value changes.
  let draft = $derived(String(value))

  /** the typed number, or null for an empty or unreadable one */
  function read(text: string): number | null {
    if (unit) return parseUnitValue(text, unit)
    const n = Number(text.trim().replace(',', '.'))
    return text.trim() !== '' && Number.isFinite(n) ? n : null
  }

  function commit(input: HTMLInputElement) {
    const typed = read(draft)
    if (typed === null || (typed < min && !clampBelow)) {
      draft = String(value)
      input.value = draft
      return
    }
    const next = Math.max(min, max === undefined ? typed : Math.min(max, typed))
    const stored = onCommit(next)
    draft = String(typeof stored === 'number' ? stored : next)
    // the draft may be what the field showed before typing, which leaves the element as typed
    input.value = draft
  }
</script>

<label class="timeline-setting">
  <span>{label}</span>
  <UnitBox unit={unit ?? word} class="timeline-setting-input"
    >{#snippet children(unitId)}<input
        type="text"
        inputmode="decimal"
        autocomplete="off"
        aria-describedby={unitId}
        value={draft}
        oninput={(event) => {
          draft = event.currentTarget.value
        }}
        onblur={(event) => commit(event.currentTarget)}
        onkeydown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            draft = String(value)
            event.currentTarget.blur()
          }
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            const base = read(draft) ?? value
            draft = String(Number((base + (event.key === 'ArrowUp' ? step : -step)).toFixed(6)))
            commit(event.currentTarget)
          }
        }}
      />{/snippet}</UnitBox
  >
</label>
