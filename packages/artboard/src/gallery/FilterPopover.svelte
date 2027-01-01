<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'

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
      if (e.key !== 'Escape' || isComposing(e)) return
      e.stopPropagation()
      e.preventDefault()
      open = false
      root?.querySelector<HTMLButtonElement>('button')?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    const offPress = onPressOutside(
      () => root,
      () => (open = false),
    )
    return () => {
      window.removeEventListener('keydown', onKey, true)
      offPress()
    }
  })
</script>

<div class="filter-popover" bind:this={root}>
  <button
    type="button"
    aria-expanded={open}
    aria-controls={panelId}
    aria-haspopup="dialog"
    onclick={() => (open = !open)}
    data-filter-button={name}
    class="filter-button"
    class:on={open || active}
  >
    <span class="filter-label">{label}</span>
    {#if badge}
      <span class="filter-badge" data-filter-badge>{badge}</span>
    {/if}
    <svg
      viewBox="0 0 24 24"
      class="chevron"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      aria-hidden="true"
    >
      <path d={open ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} stroke-linecap="round" />
    </svg>
  </button>
  {#if open}
    <div class="scrim" aria-hidden="true"></div>
    <div
      id={panelId}
      role="dialog"
      aria-label={label}
      data-filter-panel={name}
      class="filter-panel"
    >
      {@render children()}
      {#if footer}
        <div class="filter-footer">
          {@render footer()}
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .filter-popover {
    position: relative;
  }

  .filter-button {
    display: flex;
    max-width: 15rem;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    border-color: var(--color-ink-200);
    color: var(--color-ink-700);
  }

  .on {
    border-color: var(--color-brand-400);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .filter-button:not(.on):hover {
      background-color: var(--color-ink-50);
    }
  }

  .filter-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .filter-badge {
    border-radius: calc(infinity * 1px);
    background-color: var(--color-brand-600);
    padding-inline: 0.375rem;
    font-size: 10px;
    line-height: 1rem;
    font-weight: 700;
    color: var(--color-on-brand);
  }

  .chevron {
    height: 0.875rem;
    width: 0.875rem;
    flex-shrink: 0;
  }

  .scrim {
    position: fixed;
    inset: 0;
    z-index: 80;
    background-color: color-mix(in oklab, var(--color-scrim) 40%, transparent);
  }

  @media (width >= 40rem) {
    .scrim {
      display: none;
    }
  }

  .filter-panel {
    position: fixed;
    inset-inline: 0;
    bottom: 0;
    z-index: 81;
    display: flex;
    max-height: 75vh;
    flex-direction: column;
    border-top-left-radius: 1rem;
    border-top-right-radius: 1rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    box-shadow: 0 25px 50px -12px var(--ab-black-25);
  }

  @media (width >= 40rem) {
    .filter-panel {
      position: absolute;
      inset-inline: auto;
      bottom: auto;
      max-height: 24rem;
      top: 100%;
      left: 0;
      margin-top: 0.25rem;
      width: 20rem;
      border-radius: 0.75rem;
    }
  }

  .filter-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    border-top-style: solid;
    border-top-width: 1px;
    border-color: var(--color-ink-100);
    padding: 0.5rem;
  }
</style>
