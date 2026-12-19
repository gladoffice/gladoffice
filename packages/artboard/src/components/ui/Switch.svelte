<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  let {
    on,
    onChange,
    label,
    command,
  }: {
    on: boolean
    onChange: (on: boolean) => void
    label: string
    /** the coverage id, as `data-command` (docs/testing/coverage.md) */
    command?: string
  } = $props()
</script>

<button
  type="button"
  role="switch"
  aria-checked={on}
  aria-label={label}
  data-command={command}
  onclick={() => onChange(!on)}
  class="switch"
  class:on
>
  <span class="knob"></span>
</button>

<style>
  .switch {
    position: relative;
    height: 1.25rem;
    width: 2.25rem;
    flex-shrink: 0;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-200);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .switch.on {
    background-color: var(--color-brand-600);
  }

  .knob {
    position: absolute;
    top: 0.125rem;
    height: 1rem;
    width: 1rem;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-surface);
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
    transition-property: all;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
    left: 0.125rem;
  }

  .on .knob {
    left: 18px;
  }
</style>
