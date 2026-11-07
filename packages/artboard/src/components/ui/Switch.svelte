<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  let { on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string } =
    $props()
</script>

<button
  type="button"
  role="switch"
  aria-checked={on}
  aria-label={label}
  onclick={() => onChange(!on)}
  class="relative h-5 w-9 shrink-0 rounded-full transition-colors {on
    ? 'bg-brand-600'
    : 'bg-ink-200'}"
>
  <span
    class="absolute top-0.5 h-4 w-4 rounded-full bg-surface shadow transition-all {on
      ? 'left-[18px]'
      : 'left-0.5'}"
  ></span>
</button>
