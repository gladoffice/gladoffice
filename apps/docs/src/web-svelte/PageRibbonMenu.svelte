<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: consolidate page ribbon menu chrome in Svelte with keyboard focus. -->
<script lang="ts">
  import { tick, type Snippet, type ComponentProps } from 'svelte'
  import Icon from './PageRibbonIcon.svelte'
  let {
    name,
    label,
    tip = label,
    detail,
    icon,
    open,
    disabled = false,
    active = false,
    color,
    onToggle,
    onClose,
    children,
    button = $bindable(null),
    scroll = false,
    palette = false,
  }: {
    name: string
    label: string
    tip?: string
    detail?: string
    icon: ComponentProps<typeof Icon>['kind']
    open: boolean
    disabled?: boolean
    active?: boolean
    color?: string | null
    onToggle: () => void
    onClose: () => void
    children: Snippet
    button?: HTMLButtonElement | null
    scroll?: boolean
    palette?: boolean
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
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || disabled) return
    if (
      event.target instanceof HTMLInputElement ||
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
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : event.key === 'ArrowUp'
            ? index <= 0
              ? items.length - 1
              : index - 1
            : (index + 1) % items.length
    items[next]?.focus()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="rb-split-wrap" onkeydown={keydown}>
  <button
    type="button"
    class={`rb-big${active ? ' active' : ''}`}
    bind:this={button}
    {disabled}
    data-tip={tip}
    data-tip-detail={detail}
    aria-label={label}
    aria-haspopup="true"
    aria-expanded={open}
    data-page-menu={name}
    onclick={() => {
      if (!disabled) onToggle()
    }}
  >
    <span class={`rb-big-icon${color !== undefined ? ' rb-big-icon-colored' : ''}`}
      ><Icon kind={icon} />
      {#if color !== undefined}<span
          class="rb-color-bar"
          style:background={color ? `#${color}` : '#FFFFFF'}
        ></span>{/if}
      <svg
        class="rb-caret-svg"
        width="10"
        height="10"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2.6"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"><path d="M5.5 9.25 12 15.75l6.5-6.5" /></svg
      >
    </span><span>{label}</span>
  </button>
  {#if open}<div
      bind:this={panel}
      data-rb-panel=""
      style:display={palette ? 'contents' : undefined}
      class={palette ? '' : `layout-menu${scroll ? ' layout-menu-scroll' : ''}`}
      aria-label={label}
    >
      {@render children()}
    </div>{/if}
</div>
