<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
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

  export type { ActionMenuEntry } from './action-menu-entry';
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import { Check } from 'lucide';
  import { menuAt } from '@gladoffice/ui/menu-position';
  import type { ActionMenuEntry } from './action-menu-entry';
  import Icon from './Icon.svelte';

  let {
    entries,
    onOpenChange,
    id,
  }: { entries: ActionMenuEntry[]; onOpenChange?: (open: boolean) => void; id?: string } = $props();
  let menu = $state<HTMLDivElement>();
  let at = $state.raw<HTMLElement | { x: number; y: number } | null>(null);
  let launcher: HTMLElement | null = null;
  const enabled = (root = menu!) => [
    ...root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
  ];

  /** Radix-like: the menu exists only while it is open. */
  export function open(target: HTMLElement | { x: number; y: number }) {
    launcher =
      target instanceof HTMLElement ? target : (document.activeElement as HTMLElement | null);
    at = target;
  }

  export function close() {
    menu?.hidePopover();
  }

  function show(element: HTMLDivElement) {
    element.showPopover();
    const target = untrack(() => at)!;
    // a right-click menu stays in the window (docs/spec/shell.md, Menus stay in the window)
    const unfit = target instanceof HTMLElement ? null : menuAt(target)(element);
    if (target instanceof HTMLElement) positionPopover(element, target);
    enabled(element)[0]?.focus();
    onOpenChange?.(true);
    element.addEventListener('keydown', keyboard);
    return () => {
      unfit?.();
      element.removeEventListener('keydown', keyboard);
    };
  }

  /**
   * The popover sits in the top layer but stays a DOM child of what opened it: a press on
   * an item must not reach that element (a page's Select tool would take it for a press on
   * the paper beneath and clear the chosen image before the item runs).
   */
  function stop(event: Event) {
    event.stopPropagation();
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
        menu!.hidePopover();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
</script>

{#if at}
  {#key at}
    <!-- its items take the focus; the handlers only keep presses from the page beneath -->
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div
      {id}
      bind:this={menu}
      popover="auto"
      role="menu"
      onbeforetoggle={(event) => {
        if (event.newState !== 'closed') return;
        at = null;
        onOpenChange?.(false);
        launcher?.focus();
      }}
      {@attach show}
      onpointerdown={stop}
      onpointerup={stop}
      oncontextmenu={stop}
      class="fixed inset-auto z-50 m-0 h-auto w-auto min-w-[200px] max-w-[100vw] max-h-[100vh] overflow-auto rounded-md border border-slate-200 bg-white p-1 text-inherit shadow-xl"
    >
      {#each entries as entry}
        {#if entry === 'separator'}
          <div role="separator" class="my-1 h-px bg-slate-200"></div>
        {:else}
          <button
            type="button"
            role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={entry.checked}
            tabindex="-1"
            disabled={entry.disabled}
            aria-disabled={entry.disabled || undefined}
            data-testid={entry.testId}
            onpointermove={(event) => {
              if (!entry.disabled) event.currentTarget.focus();
            }}
            onclick={() => {
              menu!.hidePopover();
              entry.onSelect();
            }}
            class="flex w-full cursor-pointer select-none items-center gap-2 rounded px-2.5 py-1.5 text-left text-[13px] outline-none focus:bg-blue-600 focus:text-white"
          >
            {#if entry.checked !== undefined}
              <Icon icon={Check} size={14} class={entry.checked ? '' : 'invisible'} />
            {/if}
            {#if entry.icon}<Icon icon={entry.icon} size={16} />{/if}
            {entry.label}
          </button>
        {/if}
      {/each}
    </div>
  {/key}
{/if}
