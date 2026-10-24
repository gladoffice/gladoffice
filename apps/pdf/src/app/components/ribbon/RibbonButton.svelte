<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, type IconNode } from 'lucide';
  import Icon from '@/web-svelte/Icon.svelte';
  let {
    icon,
    label,
    onclick,
    active,
    disabled,
    size = 'large',
    hint,
    menu,
    testId,
    expanded,
    popoverTarget,
    onkeydown,
  }: {
    icon: IconNode;
    label: string;
    onclick?: (event: MouseEvent) => void;
    active?: boolean;
    disabled?: boolean;
    size?: 'large' | 'small';
    hint?: string;
    menu?: boolean;
    testId?: string;
    expanded?: boolean;
    popoverTarget?: string;
    onkeydown?: (event: KeyboardEvent) => void;
  } = $props();
</script>

<button
  type="button"
  {onclick}
  {onkeydown}
  {disabled}
  aria-pressed={active}
  popovertarget={popoverTarget}
  aria-haspopup={menu ? 'menu' : undefined}
  aria-expanded={expanded}
  data-testid={testId}
  data-tip={hint}
  class={[
    'group flex select-none items-center rounded-md border border-transparent text-[12px] leading-tight text-slate-800 outline-none transition-colors',
    'focus-visible:ring-2 focus-visible:ring-blue-500',
    size === 'large'
      ? 'h-[66px] min-w-[56px] flex-col justify-center gap-1 px-2'
      : 'h-[24px] gap-1.5 px-1.5',
    disabled
      ? 'cursor-default text-slate-400'
      : active
        ? 'border-blue-300 bg-blue-100 text-blue-900'
        : 'hover:border-slate-300 hover:bg-white active:bg-slate-200',
  ]}
>
  <Icon {icon} size={size === 'large' ? 26 : 16} strokeWidth={1.75} class="shrink-0" /><span
    class={size === 'large'
      ? 'max-w-[96px] whitespace-normal text-center [text-wrap:balance]'
      : 'whitespace-nowrap'}
  >
    {label}{#if menu}<Icon
        icon={ChevronDown}
        size={10}
        class="ml-0.5 inline-block align-middle"
      />{/if}
  </span>
</button>
