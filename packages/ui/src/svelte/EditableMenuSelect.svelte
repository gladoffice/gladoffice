<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. Svelte port of the ribbon's EditableMenuSelect (ExcelShell.tsx),
     moved from the Sheets chrome (@gladoffice/ui/svelte/EditableMenuSelect.svelte). -->
<!-- The font name and size boxes: a free-text input whose caret opens the preset
     list. Enter or clicking away commits the draft (Excel); Escape reverts it. Up or Down on
     the caret opens the list and moves through it. Keys pressed while an IME composes are
     left to the IME. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { tick } from 'svelte'
  import { dropdownOf } from '../menu-position'
  import { closeOnEscape, dismissPopover, markTyped } from '../popover-dismiss'
  import { CARET_SVG } from '../caret'
  import { menuRowsKey, type EditableMenuOption } from './menu'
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
  let caret: HTMLButtonElement | undefined = $state()
  let list: HTMLDivElement | undefined = $state()

  $effect(() => {
    if (!open) return
    return dismissPopover(close, () => [wrap])
  })
  $effect(() => {
    if (!open || !wrap) return
    // Escape drops what was typed before the list opened, and leaves a dialog around it open
    return closeOnEscape(wrap, () => {
      draft = null
      open = false
      caret?.focus()
    })
  })

  function show(): void {
    onOpen?.()
    open = true
  }
  async function caretKey(event: KeyboardEvent): Promise<void> {
    // with the list closed too, Escape drops what was typed
    if (event.key === 'Escape') draft = null
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (!open) show()
    await tick()
    const row = list?.querySelector('[aria-selected="true"]') ?? list?.firstElementChild
    ;(row as HTMLElement | null | undefined)?.focus()
  }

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
    // as in MenuSelect: the picked row goes away, so the focus goes back to its caret
    caret?.focus()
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
      bind:this={caret}
      type="button"
      class="menu-select-caret"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      {disabled}
      onkeydown={(event) => void caretKey(event)}
      onclick={() => (open ? close() : show())}
    >
      {@html trustedHtml(CARET_SVG)}
    </button>
  </span>
  {#if open}
    <div
      bind:this={list}
      class="menu-select-drop"
      role="listbox"
      tabindex="-1"
      aria-label={label}
      onkeydown={(event) =>
        menuRowsKey(event, () => {
          caret?.focus()
          close()
        })}
      {@attach dropdownOf(wrap)}
    >
      {#each options as option (option.value)}
        <button
          type="button"
          role="option"
          tabindex="-1"
          aria-selected={option.value === value}
          class:on={option.value === value}
          class:sep-above={option.sep}
          onclick={() => pick(option)}
        >
          {option.label}
        </button>
      {/each}
    </div>
  {/if}
</div>
