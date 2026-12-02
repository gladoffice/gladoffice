<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  let {
    label,
    value,
    step,
    min,
    max,
    suffix,
    onCommit,
  }: {
    label: string
    value: number
    step: number
    min: number
    /** a larger typed value commits as this one */
    max?: number
    suffix: string
    onCommit(value: number): void
  } = $props()

  // Writable: the typed draft until it is committed or the value changes.
  let draft = $derived(String(value))

  function commit() {
    const typed = Number(draft)
    if (!Number.isFinite(typed) || typed < min) {
      draft = String(value)
      return
    }
    const next = max === undefined ? typed : Math.min(max, typed)
    draft = String(next)
    onCommit(next)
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
      onblur={commit}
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
