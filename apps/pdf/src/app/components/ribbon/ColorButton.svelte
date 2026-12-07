<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte';

  let {
    label,
    value,
    onChange,
    disabled,
    testId,
    command,
  }: {
    label: string;
    value: string | null;
    onChange: (hex: string) => void;
    disabled?: boolean;
    testId?: string;
    /** The coverage id (docs/testing/coverage/pdf.json): tests select the button by it. */
    command?: string;
  } = $props();
</script>

<span class="color-button">
  <ColorDropdown
    {label}
    tip={label}
    value={value ?? '#000000'}
    disabled={disabled ?? false}
    {command}
    data-testid={testId}
    onPick={(hex) => hex && onChange(hex)}
  >
    <span class="swatch" class:no-colour={value === null} style:background={value ?? ''}></span>
    <span class="caption">{label}</span>
  </ColorDropdown>
</span>

<style>
  .color-button :global(.color-tool) {
    display: flex;
    height: 1.5rem;
    cursor: pointer;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--border-strong);
    background-color: var(--surface);
    padding-inline: 0.375rem;
    font: inherit;
    font-size: 12px;
    color: var(--text);
  }

  .color-button :global(.color-tool:disabled) {
    cursor: default;
    opacity: var(--disabled-opacity);
  }

  .color-button :global(.menu-select) {
    position: relative;
  }

  .swatch {
    height: 0.875rem;
    width: 0.875rem;
    border-radius: var(--radius-sm);
    border-style: solid;
    border-width: 1px;
    border-color: var(--text-tertiary);
  }

  .caption {
    white-space: nowrap;
  }

  .no-colour {
    background: linear-gradient(
      45deg,
      var(--checker-a) 25%,
      var(--checker-b) 25%,
      var(--checker-b) 50%,
      var(--checker-a) 50%,
      var(--checker-a) 75%,
      var(--checker-b) 75%
    );
  }
</style>
