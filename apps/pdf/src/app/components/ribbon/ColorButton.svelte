<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  let {
    label,
    value,
    onChange,
    disabled,
    testId,
  }: {
    label: string;
    value: string | null;
    onChange: (hex: string) => void;
    disabled?: boolean;
    testId?: string;
  } = $props();
</script>

<!-- `relative` keeps the hidden input inside the scrolling ribbon band. -->
<label title={label} class={['color-button', disabled && 'disabled']}>
  <span class="text" class:no-colour={value === null} style:background={value ?? ''}></span>
  <span class="color-button-text">{label}</span>
  <input
    data-testid={testId}
    type="color"
    class="color-input"
    value={value ?? '#000000'}
    {disabled}
    oninput={(event) => onChange(event.currentTarget.value)}
  />
</label>

<style>
  .color-button {
    position: relative;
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
    font-size: 12px;
    color: var(--text);
  }

  .disabled {
    pointer-events: none;
    opacity: var(--disabled-opacity);
  }

  .text {
    height: 0.875rem;
    width: 0.875rem;
    border-radius: var(--radius-sm);
    border-style: solid;
    border-width: 1px;
    border-color: var(--text-tertiary);
  }

  .color-button-text {
    white-space: nowrap;
  }

  .color-input {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border-width: 0;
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
