<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /** A gallery filter as a checkbox chip (docs/spec/gallery-frame.md, Filter controls) */
  let {
    checked = $bindable(false),
    label,
  }: {
    checked?: boolean
    label: string
  } = $props()
</script>

<label class="filter-toggle">
  <input
    type="checkbox"
    {checked}
    onchange={(event) => (checked = event.currentTarget.checked)}
    class="check"
  />
  {label}
</label>

<style>
  .filter-toggle {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200, var(--border-strong));
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700, var(--text));
  }

  .check {
    accent-color: var(--color-brand-600, var(--accent, var(--brand-wordmark)));
  }
</style>
