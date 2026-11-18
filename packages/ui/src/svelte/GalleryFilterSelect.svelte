<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * A gallery filter as a select (docs/spec/gallery-frame.md, Filter controls): `label`
   * names it for screen readers and as its tooltip; the first option is usually "any".
   */
  let {
    value = $bindable(''),
    options,
    label,
  }: {
    value?: string
    options: { value: string; label: string }[]
    label: string
  } = $props()
</script>

<select
  {value}
  onchange={(event) => (value = event.currentTarget.value)}
  aria-label={label}
  title={label}
  class="filter-select"
>
  {#each options as option (option.value)}
    <option value={option.value}>{option.label}</option>
  {/each}
</select>

<style>
  .filter-select {
    max-width: 100%;
    min-width: 0;
    cursor: pointer;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200, var(--border-strong));
    background-color: var(--color-surface, var(--surface));
    padding-inline: 0.75rem 1.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700, var(--text));
    /* the shared closed select (form-controls.css), stated here: not every host loads it */
    appearance: none;
    -webkit-appearance: none;
    background-image:
      linear-gradient(45deg, transparent 50%, currentColor 50%),
      linear-gradient(135deg, currentColor 50%, transparent 50%);
    background-position:
      calc(100% - 13px) 50%,
      calc(100% - 9px) 50%;
    background-size:
      4px 4px,
      4px 4px;
    background-repeat: no-repeat;
  }

  .filter-select:dir(rtl) {
    padding-inline: 1.75rem 0.75rem;
    background-position:
      9px 50%,
      13px 50%;
  }

  .filter-select:focus {
    border-color: var(--color-brand-400, var(--accent, var(--brand-wordmark)));
  }
</style>
