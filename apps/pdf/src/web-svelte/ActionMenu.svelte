<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  import type { IconNode } from 'lucide';
  export function positionPopover(
    panel: HTMLElement,
    at: HTMLElement | { x: number; y: number },
    offset = 2,
  ) {
    if (at instanceof HTMLElement) {
      const rect = at.getBoundingClientRect();
      at = {
        x: getComputedStyle(at).direction === 'rtl' ? rect.right - panel.offsetWidth : rect.left,
        y: rect.bottom + offset,
      };
    }
    panel.style.left = `${Math.max(0, Math.min(at.x, window.innerWidth - panel.offsetWidth))}px`;
    panel.style.top = `${Math.max(0, Math.min(at.y, window.innerHeight - panel.offsetHeight))}px`;
  }

  export type ActionMenuEntry =
    | {
        label: string;
        onSelect: () => void;
        disabled?: boolean;
        testId?: string;
        icon?: IconNode;
      }
    | 'separator';
</script>

<script lang="ts">
  import Icon from './Icon.svelte';

  let {
    entries,
    onOpenChange,
    id,
  }: { entries: ActionMenuEntry[]; onOpenChange?: (open: boolean) => void; id?: string } = $props();
  let menu: HTMLDivElement;
  let launcher: HTMLElement | null = null;
  const enabled = () => [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];

  export function open(at: HTMLElement | { x: number; y: number }) {
    launcher = at instanceof HTMLElement ? at : (document.activeElement as HTMLElement | null);
    menu.showPopover();
    positionPopover(menu, at);
    enabled()[0]?.focus();
  }

  export function close() {
    menu.hidePopover();
  }

  function keyboard(event: KeyboardEvent) {
    const items = enabled();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    switch (event.key) {
      case 'ArrowDown':
        items[(index + 1) % items.length]?.focus();
        break;
      case 'ArrowUp':
        items[(index - 1 + items.length) % items.length]?.focus();
        break;
      case 'Home':
        items[0]?.focus();
        break;
      case 'End':
        items.at(-1)?.focus();
        break;
      case 'Enter':
      case ' ':
        items[index]?.click();
        break;
      case 'Escape':
      case 'Tab':
        menu.hidePopover();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
</script>

<div
  {id}
  bind:this={menu}
  popover="auto"
  role="menu"
  onbeforetoggle={(event) => {
    onOpenChange?.(event.newState === 'open');
    if (event.newState === 'closed') launcher?.focus();
  }}
  {@attach (element) => {
    element.addEventListener('keydown', keyboard);
    return () => element.removeEventListener('keydown', keyboard);
  }}
  class="fixed inset-auto z-50 m-0 h-auto w-auto min-w-[200px] max-w-[100vw] max-h-[100vh] overflow-auto rounded-md border border-slate-200 bg-white p-1 text-inherit shadow-xl"
>
  {#each entries as entry}
    {#if entry === 'separator'}
      <div role="separator" class="my-1 h-px bg-slate-200"></div>
    {:else}
      <button
        type="button"
        role="menuitem"
        tabindex="-1"
        disabled={entry.disabled}
        aria-disabled={entry.disabled || undefined}
        data-testid={entry.testId}
        onpointermove={(event) => {
          if (!entry.disabled) event.currentTarget.focus();
        }}
        onclick={() => {
          menu.hidePopover();
          entry.onSelect();
        }}
        class="flex w-full cursor-default select-none items-center gap-2 rounded px-2.5 py-1.5 text-left text-[13px] outline-none disabled:text-slate-400 focus:bg-blue-600 focus:text-white"
      >
        {#if entry.icon}<Icon icon={entry.icon} size={16} />{/if}
        {entry.label}
      </button>
    {/if}
  {/each}
</div>
