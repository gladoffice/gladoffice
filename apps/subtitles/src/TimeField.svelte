<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A time in a text field: Enter or leaving it takes a readable one, Escape goes back, ArrowUp
     and ArrowDown step 100 ms (1 s with Shift). As the shared UnitField, a press outside applies
     the text before that press chooses another cue. -->
<script lang="ts">
  import { clearTyped, markTyped } from '@gladoffice/ui/popover-dismiss'
  import { clock, parseClock } from './clock'

  let {
    value,
    label,
    command,
    target,
    onCommit,
  }: {
    /** ms */
    value: number
    label: string
    command: string
    /** what the time belongs to: text typed for another one (an undo, the AI) is dropped */
    target?: unknown
    onCommit: (ms: number) => void
  } = $props()

  /** what is being typed; null shows the value */
  let typed = $state<string | null>(null)
  let typedFor: unknown
  let field: HTMLInputElement

  /** ends the typing */
  function drop() {
    typed = null
    clearTyped(field)
  }

  function commit() {
    const ms = typed === null || typedFor !== target ? Number.NaN : parseClock(typed)
    drop()
    if (!Number.isNaN(ms) && ms !== value) onCommit(ms)
  }

  function keydown(event: KeyboardEvent) {
    const step = { ArrowUp: 1, ArrowDown: -1 }[event.key]
    if (event.key === 'Enter') commit()
    else if (event.key === 'Escape' && typed !== null) {
      drop()
      event.stopPropagation()
    } else if (step) {
      commit()
      onCommit(Math.max(0, value + step * (event.shiftKey ? 1000 : 100)))
    } else return
    event.preventDefault()
  }
</script>

<input
  bind:this={field}
  type="text"
  class="su-time"
  dir="ltr"
  spellcheck="false"
  autocomplete="off"
  aria-label={label}
  data-command={command}
  value={typed ?? clock(value)}
  oninput={() => {
    typed = field.value
    typedFor = target
    markTyped(field, true)
  }}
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
