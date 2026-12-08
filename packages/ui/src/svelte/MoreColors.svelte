<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A palette's "More Colors…" row: it opens the suite's colour square and hex field in the
     panel (docs/spec/shell.md, Colours are the shared picker), loaded on first use so a
     palette opens without them. Each change is reported as input; a palette that closes on
     every pick passes `apply`, and the colour is held until its Apply button. -->
<script lang="ts">
  import type { Component } from 'svelte'

  let {
    label,
    color,
    disabled = false,
    apply,
    onInput,
  }: {
    label: string
    /** the current colour, any CSS colour; null shows the default blue */
    color: string | null
    disabled?: boolean
    /** the Apply button's label; omitted, every change is input at once */
    apply?: string | undefined
    /** #rrggbb, lower case */
    onInput: (hex: string) => void
  } = $props()

  type PanelProps = {
    color: string
    disabled: boolean
    apply: string | undefined
    onInput: (hex: string) => void
  }
  let Panel: Component<PanelProps> | null = $state(null)
  let open = $state(false)

  async function toggle(): Promise<void> {
    if (open || Panel) {
      open = !open
      return
    }
    try {
      Panel = (await import('./MoreColorsPanel.svelte')).default
      open = true
    } catch {
      // offline or a stale chunk after a deploy: the row stays closed, a later press retries
    }
  }
</script>

{#if open && Panel}
  <Panel color={color ?? '#4472C4'} {disabled} {apply} {onInput} />
{/if}
<button
  type="button"
  class="gcp-more"
  aria-expanded={open}
  {disabled}
  onmousedown={(event) => event.preventDefault()}
  onclick={toggle}
>
  <span class="gcp-more-icon">
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.2"
      aria-hidden="true"
    >
      <path
        d="M8 12.98a4.98 4.98 0 1 1 4.98-4.98c0 2.44-1.74 2.49-2.74 2.49-.8 0-1.25.5-1.25 1.25 0 .7-.45 1.25-1 1.25Z"
      />
      <circle cx="8.83" cy="4.93" r="0.71" fill="currentColor" stroke="none" />
      <circle cx="11.07" cy="6.71" r="0.71" fill="currentColor" stroke="none" />
      <circle cx="6.09" cy="5.51" r="0.71" fill="currentColor" stroke="none" />
      <circle cx="4.93" cy="8.25" r="0.71" fill="currentColor" stroke="none" />
    </svg>
  </span>
  {label}
</button>
