<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts" generics="T extends string">
  let {
    options,
    value,
    onChange,
    disabled = false,
    picker = false,
    label,
  }: {
    /** `command`: the option's coverage id, as `data-command` (docs/testing/coverage.md) */
    options: { value: T; label: string; title?: string; command?: string }[]
    value: T
    onChange: (v: T) => void
    disabled?: boolean
    /** a value of the document chosen in place: command search shows it, never runs it */
    picker?: boolean
    /** what is chosen, where no group around it says so */
    label?: string
  } = $props()
</script>

<div class="segmented" role={label ? 'group' : undefined} aria-label={label}>
  {#each options as o (o.value)}
    <button
      type="button"
      title={o.title}
      data-command={o.command}
      data-value={o.command ? String(o.value) : undefined}
      data-picker={picker || undefined}
      aria-pressed={value === o.value}
      {disabled}
      onclick={() => onChange(o.value)}
      class="segment"
      class:on={value === o.value}
    >
      {o.label}
    </button>
  {/each}
</div>

<style>
  .segmented {
    display: flex;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
    padding: 0.125rem;
  }

  .segment {
    display: flex;
    height: 1.75rem;
    min-width: 1.75rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    padding-inline: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    border-color: transparent;
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .segment:hover {
      color: var(--color-ink-800);
    }
  }

  .segment.on {
    border-color: var(--color-segment-edge);
    background-color: var(--color-segment-on);
    color: var(--color-ink-900);
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }
</style>
