<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: use the shared dropdown's token styles and keyboard behavior without React; preview option faces only for rows on screen. -->
<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { restedPreviews } from './rested-previews.svelte'
  let {
    value,
    options,
    onPick,
    onOpen,
    ariaLabel,
    disabled = false,
    previewFamily,
  }: {
    value: string
    options: readonly { value: string; label: string; disabled?: boolean }[]
    onPick: (value: string) => void
    onOpen?: () => void
    ariaLabel: string
    disabled?: boolean
    /** CSS font-family that previews an option; asked only for the rows on screen. */
    previewFamily?: (value: string) => string | undefined
  } = $props()
  const id = $props.id()
  const previews = restedPreviews()
  let wrap: HTMLSpanElement
  let open = $state(false)
  let active = $state('')
  const selected = $derived(options.find((option) => option.value === value))
  const activeOption = $derived(
    options.find((option) => option.value === active && !option.disabled),
  )
  function openList() {
    if (disabled) return
    onOpen?.()
    active =
      options.find((option) => option.value === value && !option.disabled)?.value ??
      options.find((option) => !option.disabled)?.value ??
      ''
    open = true
  }
  function pick(value: string) {
    if (disabled || !options.some((option) => option.value === value && !option.disabled)) return
    open = false
    onPick(value)
  }
  function keydown(event: KeyboardEvent) {
    if (disabled || event.isComposing) return
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault()
        event.stopPropagation()
        openList()
      }
      return
    }
    const enabled = options.filter((option) => !option.disabled)
    const index = enabled.findIndex((option) => option.value === active)
    if (event.key === 'Escape') open = false
    else if (event.key === 'ArrowDown')
      active = enabled[Math.min(index + 1, enabled.length - 1)]?.value ?? ''
    else if (event.key === 'ArrowUp') active = enabled[Math.max(index - 1, 0)]?.value ?? ''
    else if (event.key === 'Home') active = enabled[0]?.value ?? ''
    else if (event.key === 'End') active = enabled.at(-1)?.value ?? ''
    else if (event.key === 'Enter' || event.key === ' ') pick(active)
    else return
    event.preventDefault()
    event.stopPropagation()
  }
  $effect(() => {
    if (disabled) open = false
  })
  $effect(() => {
    if (!open) return
    if (!activeOption)
      active =
        options.find((option) => option.value === value && !option.disabled)?.value ??
        options.find((option) => !option.disabled)?.value ??
        ''
    const current = active
    void tick().then(() => {
      if (open && active === current)
        wrap
          .querySelector<HTMLElement>('[role="option"].active')
          ?.scrollIntoView?.({ block: 'nearest' })
    })
  })
  onMount(() => {
    const outside = (event: MouseEvent) => {
      if (!wrap.contains(event.target as Node)) open = false
    }
    wrap.ownerDocument.addEventListener('mousedown', outside, true)
    return () => wrap.ownerDocument.removeEventListener('mousedown', outside, true)
  })
</script>

<span class="gs-dd" bind:this={wrap}>
  <button
    type="button"
    role="combobox"
    class="gs-dd-btn"
    {disabled}
    data-value={value}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={open ? `${id}-list` : undefined}
    aria-activedescendant={open && activeOption
      ? `${id}-option-${options.indexOf(activeOption)}`
      : undefined}
    aria-label={ariaLabel}
    onclick={() => (open ? (open = false) : openList())}
    onkeydown={keydown}
    onblur={(event) => {
      if (!wrap.contains(event.relatedTarget as Node)) open = false
    }}
  >
    <span class="gs-dd-value" style:font-family={selected && previewFamily?.(selected.value)}
      >{selected?.label ?? value}</span
    >
    <span class="gs-dd-caret" aria-hidden="true"
      ><svg width="11" height="11" viewBox="0 0 24 24" fill="none"
        ><path
          d="M5.5 9.25 12 15.75l6.5-6.5"
          stroke="currentColor"
          stroke-width="2.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        /></svg
      ></span
    >
  </button>
  {#if open}
    <div
      class="gs-dd-pop"
      role="listbox"
      id={`${id}-list`}
      aria-label={ariaLabel}
      {@attach previews.list}
    >
      {#each options as option, index (option.value)}
        <button
          type="button"
          role="option"
          tabindex="-1"
          id={`${id}-option-${index}`}
          disabled={option.disabled}
          aria-selected={option.value === value}
          aria-label={option.label}
          data-value={option.value}
          title={option.label}
          class={`gs-dd-item${option.value === value ? ' selected' : ''}${option.value === active ? ' active' : ''}`}
          {@attach previewFamily && previews.row(option.value)}
          style:font-family={previewFamily && previews.shows(option.value)
            ? previewFamily(option.value)
            : undefined}
          onmouseenter={() => {
            if (!option.disabled) active = option.value
          }}
          onmousedown={(event) => event.preventDefault()}
          onclick={() => pick(option.value)}>{option.label}</button
        >
      {/each}
    </div>
  {/if}
</span>
