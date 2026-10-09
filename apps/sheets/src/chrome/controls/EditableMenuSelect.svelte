<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: Svelte port of the ribbon's EditableMenuSelect (ExcelShell.tsx). -->
<!-- Excel's font name and size boxes: a free-text input whose caret opens the
     preset list. Enter or clicking away commits the typed value, Escape reverts. -->
<script lang="ts">
  import { ICONS } from '../icons'
  import { dismissPopover } from '../popover'

  let {
    label,
    tip,
    className = '',
    value,
    options,
    onOpen,
    onPick,
    commit,
  }: {
    label: string
    tip?: string | undefined
    className?: string
    value: string
    options: readonly { value: string; label: string; sep?: boolean }[]
    /** fired by the click that opens the list (lazy option loading) */
    onOpen?: () => void
    onPick: (value: string) => void
    /** apply typed text (the caller validates; invalid input is dropped) */
    commit: (text: string) => void
  } = $props()

  let open = $state(false)
  let draft: string | null = $state(null)
  let wrap: HTMLDivElement | undefined = $state()

  $effect(() => {
    if (!open) return
    return dismissPopover(
      () => (open = false),
      () => [wrap],
    )
  })

  function commitDraft(): void {
    const text = draft?.trim()
    if (text && text !== value) commit(text)
    draft = null
  }
</script>

<div bind:this={wrap} class="menu-select">
  <span class="{className} menu-select-edit" data-tip={tip}>
    <input
      value={draft ?? value}
      aria-label={label}
      onfocus={(event) => event.currentTarget.select()}
      oninput={(event) => (draft = event.currentTarget.value)}
      onkeydown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        else if (event.key === 'Escape') {
          draft = null
          event.currentTarget.blur()
        }
      }}
      onblur={(event) => {
        // focus moved into the list: the option click wins
        if (wrap?.contains(event.relatedTarget as Node | null)) return
        commitDraft()
      }}
    />
    <button
      type="button"
      class="menu-select-caret"
      aria-label={label}
      aria-haspopup="listbox"
      aria-expanded={open}
      onclick={() => {
        if (!open) onOpen?.()
        open = !open
      }}
    >
      {@html ICONS.caret}
    </button>
  </span>
  {#if open}
    <div class="menu-select-drop" role="listbox" aria-label={label}>
      {#each options as option (option.value)}
        <button
          type="button"
          role="option"
          aria-selected={option.value === value}
          class:on={option.value === value}
          class:sep-above={option.sep}
          onclick={() => {
            open = false
            draft = null
            onPick(option.value)
          }}
        >
          {option.label}
        </button>
      {/each}
    </div>
  {/if}
</div>
