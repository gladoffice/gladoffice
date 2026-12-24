<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A time in a text field: Enter or leaving it takes a readable one, Escape goes back, ArrowUp
     and ArrowDown step 100 ms (1 s with Shift). -->
<script lang="ts">
  import { clock, parseClock } from './clock'

  let {
    value,
    label,
    command,
    onCommit,
  }: {
    /** ms */
    value: number
    label: string
    command: string
    onCommit: (ms: number) => void
  } = $props()

  /** what is being typed; null shows the value */
  let typed = $state<string | null>(null)

  function commit() {
    const ms = typed === null ? Number.NaN : parseClock(typed)
    typed = null
    if (!Number.isNaN(ms) && ms !== value) onCommit(ms)
  }

  function keydown(event: KeyboardEvent) {
    const step = { ArrowUp: 1, ArrowDown: -1 }[event.key]
    if (event.key === 'Enter') commit()
    else if (event.key === 'Escape' && typed !== null) {
      typed = null
      event.stopPropagation()
    } else if (step) {
      commit()
      onCommit(Math.max(0, value + step * (event.shiftKey ? 1000 : 100)))
    } else return
    event.preventDefault()
  }
</script>

<input
  type="text"
  class="su-time"
  dir="ltr"
  spellcheck="false"
  autocomplete="off"
  aria-label={label}
  data-command={command}
  value={typed ?? clock(value)}
  oninput={(event) => (typed = event.currentTarget.value)}
  onkeydown={keydown}
  onblur={commit}
/>

<style>
  .su-time {
    width: 12ch;
    box-sizing: content-box;
    font-variant-numeric: tabular-nums;
  }
</style>
