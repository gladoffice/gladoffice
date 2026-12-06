<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * A gallery filter as a select (docs/spec/gallery-frame.md, Filter controls): `label`
   * names it for screen readers and as its tooltip; the first option is usually "any". The
   * shared Select (docs/spec/shell.md, UI consistency: Selects are our own) in the gallery
   * filters' chip look, as GalleryColorSelect.
   */
  import Select from './Select.svelte'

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

<span class="gallery-filter-select">
  <Select bind:value {options} {label} title={label} class="filter-select" />
</span>

<style>
  .gallery-filter-select {
    display: inline-flex;
    max-width: 100%;
    min-width: 0;
  }
  .gallery-filter-select :global(.filter-select) {
    gap: 0.375rem;
    cursor: pointer;
    border-radius: 0.75rem;
    border: 1px solid var(--color-ink-200, var(--border-strong));
    background-color: var(--color-surface, var(--surface));
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700, var(--text));
  }
  .gallery-filter-select :global(.filter-select:focus-visible) {
    border-color: var(--color-brand-400, var(--accent, var(--brand-wordmark)));
  }
  .gallery-filter-select :global(.menu-select-drop) {
    font-size: 0.75rem;
  }
</style>
