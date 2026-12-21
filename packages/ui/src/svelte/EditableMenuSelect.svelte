<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. Svelte port of the ribbon's EditableMenuSelect (ExcelShell.tsx),
     moved from the Sheets chrome (@gladoffice/ui/svelte/EditableMenuSelect.svelte). -->
<!-- The font name and size boxes: a free-text input whose caret opens the preset
     list. Enter or clicking away commits the draft (Excel); Escape reverts it. Keys
     pressed while an IME composes are left to the IME. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { dropdownOf } from '../menu-position'
  import { dismissPopover, markTyped } from '../popover-dismiss'
  import { CARET_SVG } from '../caret'
  import type { EditableMenuOption } from './menu'
  import { formatUnitValue, parseUnitValue, type Unit } from '../units'
  import { isComposing } from '../composing'
  import UnitBox from './UnitBox.svelte'

  let {
    label,
    tip,
    className = '',
    value,
    options,
    disabled = false,
    inputmode,
    onOpen,
    onPick,
    commit,
    command,
    unit,
    step,
  }: {
    label: string
    tip?: string | undefined
    className?: string
    value: string
    options: readonly EditableMenuOption[]
    disabled?: boolean
    inputmode?: 'text' | 'decimal' | 'numeric' | undefined
    /** fired when the list opens (lazy option loading) */
    onOpen?: () => void
    /** a list entry was clicked */
    onPick: (value: string) => void
    /** apply typed text (the caller validates; invalid input is dropped) */
    commit: (text: string) => void
    /** the text box's command id (`data-command`) */
    command?: string | undefined
    /** the unit drawn inside the text box (the font size's pt); see UnitBox */
    unit?: Unit | undefined
    /** ArrowUp and ArrowDown commit the value one step up or down (shell.md, Units) */
    step?: number | undefined
  } = $props()

  let open = $state(false)
  let draft: string | null = $state(null)
  let wrap: HTMLDivElement | undefined = $state()

  $effect(() => {
    if (!open) return
    return dismissPopover(close, () => [wrap])
  })

  /** closed without a pick: what was typed before the list opened applies */
  function close(): void {
    open = false
    commitDraft()
  }
  function commitDraft(): void {
    const text = draft?.trim()
    if (text && text !== value) commit(text)
    draft = null
  }
  function pick(option: EditableMenuOption): void {
    open = false
    draft = null
    onPick(option.value)
  }

  function keydown(event: KeyboardEvent & { currentTarget: HTMLInputElement }): void {
    if (isComposing(event)) return
    if (step && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault()
      const base = parseUnitValue(draft ?? value, unit ?? '')
      if (base === null) return
      draft = null
      commit(formatUnitValue(base + (event.key === 'ArrowUp' ? step : -step)))
      return
    }
    if (event.key === 'Enter') close()
    else if (event.key === 'Escape') {
      open = false
      draft = null
    } else return
    event.preventDefault()
    event.currentTarget.blur()
  }
  /** Escape on the caret or in the list drops what was typed, before it closes the list */
  function escape(event: KeyboardEvent): void {
    if (event.key === 'Escape') draft = null
  }
</script>

<div
  bind:this={wrap}
  class="menu-select"
  data-typed-area
  onfocusout={(event) => {
    // the focus moved to the caret or into the list: a pick wins over what was typed
    if (!wrap?.contains(event.relatedTarget as Node | null)) commitDraft()
  }}
>
  <span class="{className} menu-select-edit" data-tip={tip}>
    <UnitBox unit={unit ?? ''} class="menu-select-unit">
      {#snippet children(unitId)}
        <input
          value={draft ?? value}
          data-command={command}
          aria-label={label}
          aria-describedby={unitId}
          {inputmode}
          {disabled}
          onfocus={(event) => event.currentTarget.select()}
          oninput={(event) => {
            markTyped(event.currentTarget)
            draft = event.currentTarget.value
          }}
          onkeydown={keydown}
        />
      {/snippet}
    </UnitBox>
    <button
      type="button"
      class="menu-select-caret"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      {disabled}
      onkeydown={escape}
      onclick={() => {
        if (open) return close()
        onOpen?.()
        open = true
      }}
    >
      {@html trustedHtml(CARET_SVG)}
    </button>
  </span>
  {#if open}
    <div class="menu-select-drop" role="listbox" aria-label={label} {@attach dropdownOf(wrap)}>
      {#each options as option (option.value)}
        <button
          type="button"
          role="option"
          aria-selected={option.value === value}
          class:on={option.value === value}
          class:sep-above={option.sep}
          onkeydown={escape}
          onclick={() => pick(option)}
        >
          {option.label}
        </button>
      {/each}
    </div>
  {/if}
</div>
