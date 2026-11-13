<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '@gladoffice/ui/color-picker.css'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import type { SceneController } from './controller.svelte'

  /**
   * A labelled colour well with the shared palette (@gladoffice/ui ColorDropdown). With
   * `auto` and no value (the scene's background following the theme) the well shows the
   * theme's canvas colour, as the viewport does.
   */
  let {
    controller,
    label,
    value,
    auto,
    onPick,
  }: {
    controller: SceneController
    label: string
    value: string
    /** the label of a "no colour" choice, which picks null */
    auto?: string
    onPick: (hex: string | null) => void
  } = $props()
  const c = $derived(controller)
</script>

<div class="s3-color" class:s3-color-auto={Boolean(auto) && !value}>
  <span class="s3-color-label">{label}</span>
  <ColorDropdown
    {label}
    tip={label}
    {value}
    themeColors={c.t('themeColors')}
    standardColors={c.t('standardColors')}
    moreColors={c.t('moreColors')}
    {auto}
    popClass="s3-color-pop"
    onPick={(hex) => {
      if (hex || auto) onPick(hex)
    }}
  />
</div>

<style>
  .s3-color {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .s3-color-label {
    flex: 1;
    color: var(--text-secondary);
  }
  .s3-color :global(.menu-select) {
    position: relative;
  }
  .s3-color :global(.color-well) {
    width: 48px;
    height: 28px;
    padding: 0;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .s3-color-auto :global(.color-well) {
    background: var(--canvas);
  }
  .s3-color :global(.s3-color-pop) {
    position: absolute;
    top: calc(100% + 4px);
    inset-inline-end: 0;
    z-index: 10;
  }
</style>
