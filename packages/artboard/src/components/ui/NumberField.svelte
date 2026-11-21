<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  let {
    value,
    onCommit,
    min = -99999,
    max = 99999,
    step = 1,
    suffix,
    width = 64,
    label,
    ariaLabel,
    blurOnEnter = false,
    command,
  }: {
    value: number
    onCommit: (v: number) => void
    min?: number
    max?: number
    step?: number
    suffix?: string
    width?: number
    label?: string
    /** the field's name when its visible name is elsewhere (a row heading) */
    ariaLabel?: string
    /** Enter commits by leaving the field, so the next Ctrl+Z undoes the edit in the editor
     *  rather than the text in the field */
    blurOnEnter?: boolean
    /** the coverage id, as `data-command` (docs/testing/coverage.md) */
    command?: string
  } = $props()

  /** what the user is typing; null shows the value */
  let text = $state<string | null>(null)

  const commit = (raw: string) => {
    const v = parseFloat(raw)
    if (!Number.isNaN(v)) onCommit(Math.max(min, Math.min(max, v)))
    text = null
  }
</script>

<label class="number-field">
  {#if label}<span class="hint">{label}</span>{/if}
  <input
    type="text"
    inputmode="decimal"
    aria-label={ariaLabel ?? (label || undefined)}
    data-command={command}
    value={text ?? String(Math.round(value * 100) / 100)}
    style:width="{width}px"
    oninput={(e) => (text = e.currentTarget.value)}
    onblur={(e) => commit(e.currentTarget.value)}
    onkeydown={(e) => {
      if (e.key === 'Enter') {
        // leaving commits (onblur)
        if (blurOnEnter) e.currentTarget.blur()
        else commit(e.currentTarget.value)
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        onCommit(Math.min(max, value + step))
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        onCommit(Math.max(min, value - step))
      }
    }}
    class="value"
  />
  {#if suffix}<span class="hint">{suffix}</span>{/if}
</label>

<style>
  .number-field {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  .number-field:focus-within {
    border-color: var(--color-brand-400);
  }

  .hint {
    color: var(--color-ink-400);
  }

  .value {
    background-color: transparent;
    text-align: right;
    font-weight: 500;
    outline-style: none;
  }
</style>
