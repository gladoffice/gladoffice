<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: Svelte port of the ribbon's EditableMenuSelect (ExcelShell.tsx),
     moved from the Sheets chrome (@gladoffice/ui/svelte/EditableMenuSelect.svelte); adds the
     Enter-only commit mode, arrow keys, autocomplete and focus callbacks for Docs. -->
<!-- The font name and size boxes: a free-text input whose caret opens the preset
     list. Escape reverts the draft. `commitOn="blur"` (Excel) commits on Enter or on
     clicking away; `commitOn="enter"` (Word) commits on Enter only, and leaving the box
     drops the draft. Keys pressed while an IME composes are left to the IME. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { dismissPopover } from '../popover-dismiss'
  import { CARET_SVG, type EditableMenuOption } from './menu'

  let {
    label,
    tip,
    className = '',
    value,
    options,
    disabled = false,
    inputmode,
    commitOn = 'blur',
    arrowKeys = false,
    autocomplete = false,
    onOpen,
    onPick,
    commit,
    onFocus,
    onBlur,
    onDone,
  }: {
    label: string
    tip?: string | undefined
    className?: string
    value: string
    options: readonly EditableMenuOption[]
    disabled?: boolean
    inputmode?: 'text' | 'decimal' | 'numeric' | undefined
    /** 'blur': Enter or leaving the box commits the draft; 'enter': only Enter does */
    commitOn?: 'blur' | 'enter'
    /** ArrowDown / ArrowUp open the list and step through it, showing the entry in the box */
    arrowKeys?: boolean
    /** typing completes the first entry whose label starts with the text and opens the list */
    autocomplete?: boolean
    /** fired when the list opens (lazy option loading) */
    onOpen?: () => void
    /** a list entry was chosen (click, or Enter on the highlighted entry) */
    onPick: (value: string) => void
    /** apply typed text (the caller validates; invalid input is dropped) */
    commit: (text: string) => void
    /** the input gained focus (e.g. keep the document selection painted) */
    onFocus?: (event: FocusEvent) => void
    /** the input lost focus; `relatedTarget` inside the control means the list took it */
    onBlur?: (event: FocusEvent) => void
    /** Enter or Escape finished the edit and the input blurred (e.g. refocus the document) */
    onDone?: () => void
  } = $props()

  let open = $state(false)
  let draft: string | null = $state(null)
  /** highlighted list entry (arrow keys, autocomplete); -1 = none */
  let active = $state(-1)
  let wrap: HTMLDivElement | undefined = $state()

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [wrap],
    )
  })
  $effect(() => {
    if (open && active >= 0)
      wrap?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' })
  })

  function openList(): void {
    if (open) return
    onOpen?.()
    open = true
  }
  function commitDraft(): void {
    const text = draft?.trim()
    if (text && text !== value) commit(text)
    draft = null
    active = -1
  }
  function cancelDraft(): void {
    draft = null
    active = -1
  }
  function pick(option: EditableMenuOption): void {
    open = false
    cancelDraft()
    onPick(option.value)
  }

  async function typed(event: Event & { currentTarget: HTMLInputElement }): Promise<void> {
    const input = event.currentTarget
    const text = input.value
    draft = text
    active = -1
    if (!autocomplete) return
    const prefix = text.trim().toLowerCase()
    active = prefix ? options.findIndex((o) => o.label.toLowerCase().startsWith(prefix)) : -1
    openList()
    const match = options[active]
    // oninput delivers an InputEvent; its handler type only says Event
    const native = event as unknown as InputEvent
    if (
      !match ||
      native.inputType !== 'insertText' ||
      native.isComposing ||
      match.label.length <= text.length ||
      input.selectionStart !== text.length
    )
      return
    // complete in place and select the completed tail, so typing on overwrites it
    draft = match.label
    input.value = match.label
    input.setSelectionRange(text.length, match.label.length)
    await tick()
    if (draft === match.label && document.activeElement === input)
      input.setSelectionRange(text.length, match.label.length)
  }

  function step(down: boolean): void {
    openList()
    const from = active >= 0 ? active : options.findIndex((o) => o.value === value)
    const next =
      from < 0
        ? down
          ? 0
          : options.length - 1
        : Math.max(0, Math.min(options.length - 1, from + (down ? 1 : -1)))
    const option = options[next]
    if (!option) return
    active = next
    draft = option.label
  }

  function keydown(event: KeyboardEvent & { currentTarget: HTMLInputElement }): void {
    if (event.isComposing) return
    const input = event.currentTarget
    if (event.key === 'Enter') {
      event.preventDefault()
      const option = options[active]
      if (option) pick(option)
      else {
        open = false
        commitDraft()
      }
      input.blur()
      onDone?.()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      open = false
      cancelDraft()
      input.blur()
      onDone?.()
    } else if (arrowKeys && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault()
      step(event.key === 'ArrowDown')
    }
  }
</script>

<div bind:this={wrap} class="menu-select">
  <span class="{className} menu-select-edit" data-tip={tip}>
    <input
      value={draft ?? value}
      aria-label={label}
      aria-autocomplete={autocomplete ? 'both' : undefined}
      {inputmode}
      {disabled}
      onfocus={(event) => {
        event.currentTarget.select()
        onFocus?.(event)
      }}
      oninput={typed}
      onkeydown={keydown}
      onblur={(event) => {
        onBlur?.(event)
        // focus moved into the list: the option click wins
        if (wrap?.contains(event.relatedTarget as Node | null)) return
        if (commitOn === 'blur') commitDraft()
        else cancelDraft()
      }}
    />
    <button
      type="button"
      class="menu-select-caret"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      {disabled}
      onclick={() => (open ? (open = false) : openList())}
    >
      {@html CARET_SVG}
    </button>
  </span>
  {#if open}
    <div class="menu-select-drop" role="listbox" aria-label={label}>
      {#each options as option, index (option.value)}
        {#if option.heading}
          <div class="menu-select-heading" role="presentation">{option.heading}</div>
        {/if}
        <button
          type="button"
          role="option"
          data-index={index}
          aria-selected={option.value === value}
          class:on={option.value === value}
          class:active={index === active}
          class:sep-above={option.sep}
          style:font-family={option.font}
          onclick={() => pick(option)}
        >
          {option.label}
        </button>
      {/each}
    </div>
  {/if}
</div>
