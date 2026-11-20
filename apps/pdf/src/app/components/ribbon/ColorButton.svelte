<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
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
    /** The coverage id (docs/testing/coverage/pdf.json): tests select the input by it. */
    command?: string;
  } = $props();
</script>

<!-- `relative` keeps the hidden input inside the scrolling ribbon band. -->
<label title={label} class="color-button" data-disabled={disabled || undefined}>
  <span class="swatch" class:no-colour={value === null} style:background={value ?? ''}></span>
  <span class="caption">{label}</span>
  <input
    data-testid={testId}
    data-command={command}
    aria-label={label}
    type="color"
    class="sr-only"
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

  .color-button[data-disabled] {
    pointer-events: none;
    opacity: var(--disabled-opacity);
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

  .sr-only {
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

  /* its input is hidden: the command search's pulse on it shows on the button
     (docs/spec/command-search.md, the keyframes are the search's own) */
  .color-button:has(> :global(.gladoffice-command-search-pulse)) {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    animation: gladoffice-command-search-pulse 0.5s ease-in-out 3;
  }

  @media (prefers-reduced-motion: reduce) {
    .color-button:has(> :global(.gladoffice-command-search-pulse)) {
      animation: none;
    }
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
