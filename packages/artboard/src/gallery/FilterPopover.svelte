<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  /**
   * A gallery filter's button and its popover (docs/spec/shell.md, Home › Templates ›
   * Gallery filters): under the button on wider screens, a sheet over a scrim on phones.
   * Escape or a press outside closes it; the host's content decides the rest.
   */
  let {
    label,
    badge,
    active = false,
    open = $bindable(false),
    name,
    onOpen,
    children,
    footer,
  }: {
    /** the button's text, already translated */
    label: string
    /** a small count beside the label */
    badge?: number
    /** a filter is in effect: the button is marked */
    active?: boolean
    open?: boolean
    /** `data-filter` of the button and the panel */
    name: string
    onOpen?: () => void
    children: Snippet
    footer?: Snippet
  } = $props()

  const panelId = $props.id()
  let root = $state<HTMLDivElement>()

  $effect(() => {
    if (open) onOpen?.()
  })

  // Escape or a press outside closes it
  $effect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      open = false
      root?.querySelector<HTMLButtonElement>('button')?.focus()
    }
    const onDown = (e: PointerEvent) => {
      if (root && !root.contains(e.target as Node)) open = false
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown, true)
    }
  })
</script>

<div class="relative" bind:this={root}>
  <button
    type="button"
    aria-expanded={open}
    aria-controls={panelId}
    aria-haspopup="dialog"
    onclick={() => (open = !open)}
    data-filter-button={name}
    class="flex max-w-60 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium {open ||
    active
      ? 'border-brand-400 text-brand-700'
      : 'border-ink-200 text-ink-700 hover:bg-ink-50'}"
  >
    <span class="truncate">{label}</span>
    {#if badge}
      <span
        class="rounded-full bg-brand-600 px-1.5 text-[10px] leading-4 font-bold text-on-brand"
        data-filter-badge>{badge}</span
      >
    {/if}
    <svg
      viewBox="0 0 24 24"
      class="h-3.5 w-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      aria-hidden="true"
    >
      <path d={open ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} stroke-linecap="round" />
    </svg>
  </button>
  {#if open}
    <div class="fixed inset-0 z-[80] bg-scrim/40 sm:hidden" aria-hidden="true"></div>
    <div
      id={panelId}
      role="dialog"
      aria-label={label}
      data-filter-panel={name}
      class="fixed inset-x-0 bottom-0 z-[81] flex max-h-[75vh] flex-col rounded-t-2xl border border-ink-200 bg-surface shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-full sm:left-0 sm:mt-1 sm:max-h-96 sm:w-80 sm:rounded-xl"
    >
      {@render children()}
      {#if footer}
        <div class="flex items-center justify-between gap-2 border-t border-ink-100 p-2">
          {@render footer()}
        </div>
      {/if}
    </div>
  {/if}
</div>
