<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  let {
    value,
    disabled,
    label,
    onCommit,
    onFocus,
    onBlur,
    command,
  }: {
    value: number
    disabled: boolean
    label: string
    onCommit: (twips: number) => void
    onFocus: () => void
    onBlur: (event: FocusEvent) => void
    /** the field's command id (`data-command`), by which command search finds it */
    command?: string
  } = $props()
  let input: HTMLInputElement
  let initial = 0
  $effect(() => {
    const shown = Math.round(value / 20)
    if (input && input.ownerDocument.activeElement !== input) input.value = String(shown)
  })
  function blur(event: FocusEvent) {
    const raw = input.value.trim()
    const points = raw === '' ? 0 : Math.min(400, Math.max(0, Number(raw)))
    if (!disabled && Number.isFinite(points) && Math.round(points * 20) !== initial)
      onCommit(Math.round(points * 20))
    input.value = String(Math.round(value / 20))
    onBlur(event)
  }
</script>

<input
  bind:this={input}
  type="number"
  min="0"
  max="400"
  step="1"
  {disabled}
  aria-label={label}
  data-command={command}
  onfocus={() => {
    initial = value
    onFocus()
  }}
  onblur={blur}
  onkeydown={(event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault()
      input.blur()
    }
  }}
/>
