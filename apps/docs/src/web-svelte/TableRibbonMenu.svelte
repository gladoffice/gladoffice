<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: retain contextual table menu chrome with local keyboard navigation. -->
<script lang="ts">
  import { tick, type Snippet } from 'svelte'
  import Icon from './TableRibbonIcon.svelte'
  let {
    name,
    label,
    tip = label,
    icon,
    open,
    disabled = false,
    onToggle,
    onClose,
    children,
    leading,
    buttonClass = 'table-command-button',
    wrapClass = '',
    iconSize = 20,
    row = false,
    small,
    swatch,
    caretOnly = false,
    palette = false,
    button = $bindable(null),
  }: {
    name: string
    label: string
    tip?: string
    icon?: string
    open: boolean
    disabled?: boolean
    onToggle: () => void
    onClose: () => void
    children: Snippet
    leading?: Snippet
    buttonClass?: string
    wrapClass?: string
    iconSize?: number
    row?: boolean
    small?: string
    swatch?: string
    caretOnly?: boolean
    palette?: boolean
    button?: HTMLButtonElement | null
  } = $props()
  let panel = $state<HTMLDivElement>()
  async function keydown(event: KeyboardEvent) {
    if (event.isComposing) return
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      onClose()
      button?.focus()
      return
    }
    if (
      disabled ||
      !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) ||
      (event.target as HTMLElement).matches('input, textarea, select') ||
      (event.target as HTMLElement).closest('[role="grid"]')
    )
      return
    event.preventDefault()
    event.stopPropagation()
    if (!open) {
      onToggle()
      await tick()
    }
    const items = [...(panel?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowUp'
            ? at <= 0
              ? items.length - 1
              : at - 1
            : (at + 1) % items.length
    items[next]?.focus()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class={`rb-split-wrap ${wrapClass}`} onkeydown={keydown}>
  {@render leading?.()}
  <button
    type="button"
    class={`${buttonClass}${open ? ' active' : ''}`}
    bind:this={button}
    {disabled}
    data-table-menu={name}
    data-tip={tip}
    aria-label={label}
    aria-haspopup="true"
    aria-expanded={open}
    onclick={() => {
      if (!disabled) onToggle()
    }}
  >
    {#if swatch}<span class="table-pen-swatch" style:background={`#${swatch}`}
      ></span>{:else if !caretOnly}
      {#if icon}<Icon kind={icon} size={iconSize} />{/if}
      {#if row}<span>{label}</span>{:else}<span class="table-command-copy"
          ><span>{label}</span>{#if small}<small>{small}</small>{/if}</span
        >{/if}
    {/if}
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"><path d="M5.5 9.25 12 15.75l6.5-6.5" /></svg
    >
  </button>
  {#if open}<div
      bind:this={panel}
      data-rb-panel=""
      class={palette ? '' : 'layout-menu table-autofit-menu'}
      style:display={palette ? 'contents' : undefined}
    >
      {@render children()}
    </div>{/if}
</div>
