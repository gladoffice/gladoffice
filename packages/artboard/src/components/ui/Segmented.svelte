<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts" generics="T extends string">
  let {
    options,
    value,
    onChange,
    disabled = false,
  }: {
    options: { value: T; label: string; title?: string }[]
    value: T
    onChange: (v: T) => void
    disabled?: boolean
  } = $props()
</script>

<div class="flex rounded-lg bg-ink-100 p-0.5">
  {#each options as o (o.value)}
    <button
      type="button"
      title={o.title}
      aria-pressed={value === o.value}
      {disabled}
      onclick={() => onChange(o.value)}
      class="flex h-7 min-w-7 items-center justify-center rounded-md border px-1.5 text-xs font-medium transition-colors {value ===
      o.value
        ? 'border-segment-edge bg-segment-on text-ink-900 shadow-sm'
        : 'border-transparent text-ink-500 hover:text-ink-800'}"
    >
      {o.label}
    </button>
  {/each}
</div>
