<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. Svelte port of the shared Dropdown (@gladoffice/ui dropdown.tsx),
     moved from the Sheets chrome (@gladoffice/ui/svelte/Dropdown.svelte). -->
<!-- A themed select: a framed trigger with the current option and a caret opening
     an anchored list (dropdown.css, gs-dd classes). Focus stays on the trigger;
     arrows, Home, End, Enter and Escape operate the open list. -->
<script lang="ts" generics="K extends string">
  import { installPopoverDismiss } from '../popover-dismiss'

  interface Option {
    readonly value: K
    readonly label: string
    readonly disabled?: boolean
  }

  let {
    value,
    options,
    onPick,
    className = '',
    ariaLabel,
    disabled = false,
    tip,
  }: {
    value: K
    options: readonly Option[]
    onPick: (value: K) => void
    /** extra wrapper classes (dialogs set the width there) */
    className?: string
    /** control name for assistive tech; defaults to the current option's label */
    ariaLabel?: string | undefined
    disabled?: boolean
    tip?: string | undefined
  } = $props()

  const listId = `gs-dd-${Math.random().toString(36).slice(2)}`
  let open = $state(false)
  let active = $state(0)
  let wrap: HTMLSpanElement | undefined = $state()
  let pop: HTMLDivElement | undefined = $state()
  const current = $derived(options.find((option) => option.value === value))
  const activeOption = $derived(
    open && options[active] !== undefined && !options[active]?.disabled ? active : null,
  )

  const nextEnabled = (start: number, step: 1 | -1): number => {
    for (let i = start; i >= 0 && i < options.length; i += step) if (!options[i]!.disabled) return i
    return -1
  }
  const reconcile = (index: number): number => {
    if (index >= 0 && index < options.length && !options[index]!.disabled) return index
    const selected = options.findIndex((option) => option.value === value)
    if (selected >= 0 && !options[selected]!.disabled) return selected
    const start = index >= 0 && index < options.length ? index : 0
    const forward = nextEnabled(start, 1)
    return forward >= 0 ? forward : nextEnabled(Math.min(start, options.length - 1), -1)
  }

  $effect(() => {
    if (!open) return
    return installPopoverDismiss(() => (open = false), { inside: () => [wrap] })
  })
  $effect(() => {
    if (open) pop?.querySelectorAll('.gs-dd-item')[active]?.scrollIntoView?.({ block: 'nearest' })
  })

  function openList(): void {
    active = reconcile(options.findIndex((option) => option.value === value))
    open = true
  }
  function pick(option: Option): void {
    if (option.disabled) return
    open = false
    onPick(option.value)
  }
  function move(step: 1 | -1): void {
    const at = active >= 0 && active < options.length ? active : -1
    const start = at < 0 ? (step === 1 ? 0 : options.length - 1) : at + step
    const next = nextEnabled(start, step)
    active = next < 0 ? reconcile(at) : next
  }
  function keydown(event: KeyboardEvent): void {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault()
        openList()
      }
      return
    }
    if (event.key === 'Escape') open = false
    else if (event.key === 'ArrowDown') move(1)
    else if (event.key === 'ArrowUp') move(-1)
    else if (event.key === 'Home') active = nextEnabled(0, 1)
    else if (event.key === 'End') active = nextEnabled(options.length - 1, -1)
    else if (event.key === 'Enter' || event.key === ' ') {
      const option = options[reconcile(active)]
      if (option) pick(option)
    } else return
    event.preventDefault()
    // keys the open list handles stay here: a bubbling Escape would close the dialog
    event.stopPropagation()
  }
</script>

<span bind:this={wrap} class="gs-dd {className}">
  <!-- svelte-ignore a11y_role_supports_aria_props_implicit -->
  <button
    type="button"
    class="gs-dd-btn"
    {disabled}
    data-value={value}
    data-tip={tip}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={open ? listId : undefined}
    aria-activedescendant={activeOption === null ? undefined : `${listId}-${activeOption}`}
    aria-label={ariaLabel ?? current?.label ?? value}
    onclick={() => (open ? (open = false) : openList())}
    onkeydown={keydown}
    onblur={(event) => {
      if (!wrap?.contains(event.relatedTarget as Node | null)) open = false
    }}
  >
    <span class="gs-dd-value">{current ? current.label : value}</span>
    <span class="gs-dd-caret" aria-hidden="true">
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none">
        <path
          d="M5.5 9.25 12 15.75l6.5-6.5"
          stroke="currentColor"
          stroke-width="2.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </span>
  </button>
  {#if open}
    <div bind:this={pop} class="gs-dd-pop" role="listbox" id={listId}>
      {#each options as option, index (option.value)}
        <button
          id="{listId}-{index}"
          type="button"
          role="option"
          tabindex="-1"
          disabled={option.disabled}
          aria-selected={option.value === value}
          aria-label={option.label}
          data-value={option.value}
          title={option.label}
          class="gs-dd-item"
          class:selected={option.value === value}
          class:active={index === active && !option.disabled}
          onmouseenter={() => {
            if (!option.disabled) active = index
          }}
          onmousedown={(event) => event.preventDefault()}
          onclick={() => pick(option)}>{option.label}</button
        >
      {/each}
    </div>
  {/if}
</span>
