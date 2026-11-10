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
<label
  title={label}
  class={[
    'relative flex h-6 cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-1.5 text-[12px] text-slate-700',
    disabled && 'pointer-events-none opacity-(--disabled-opacity)',
  ]}
>
  <span
    class="h-3.5 w-3.5 rounded-sm border border-slate-400"
    class:no-colour={value === null}
    style:background={value ?? ''}
  ></span>
  <span class="whitespace-nowrap">{label}</span>
  <input
    data-testid={testId}
    type="color"
    class="sr-only"
    value={value ?? '#000000'}
    {disabled}
    oninput={(event) => onChange(event.currentTarget.value)}
  />
</label>

<style>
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
