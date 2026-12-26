<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  let {
    label,
    value,
    step,
    min,
    max,
    clampBelow = false,
    suffix,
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
    suffix: string
    /** may return the value it stored (rounded, clamped), which the field then shows */
    onCommit(value: number): number | void
  } = $props()

  // Writable: the typed draft until it is committed or the value changes.
  let draft = $derived(String(value))

  function commit(input: HTMLInputElement) {
    if (draft === String(value)) return
    const typed = Number(draft)
    if (!Number.isFinite(typed) || (typed < min && !clampBelow)) {
      draft = String(value)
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
  <span class="timeline-setting-input">
    <input
      type="number"
      value={draft}
      {min}
      {max}
      {step}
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
      }}
    />
    <span>{suffix}</span>
  </span>
</label>
