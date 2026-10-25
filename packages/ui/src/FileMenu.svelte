<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The File menu every editor shares. -->
<script lang="ts" module>
  export interface FileMenuItem {
    label: string
    /** Mac notation (⌘O, ⇧⌘S); displayed with localized key names elsewhere. */
    shortcut?: string
    disabled?: boolean
    /** an option that is on or off: shown with a check mark (menuitemcheckbox) */
    checked?: boolean
    separatorBefore?: boolean
    onSelect: () => void
  }
</script>

<script lang="ts">
  import { isLang, platformShortcuts } from '@gladoffice/i18n'
  import { FILE_MENU_LABELS } from './strings-file-menu'
  import './file-menu.css'

  let {
    lang,
    onOpen,
    onSave,
    onSaveAs,
    canSave = true,
    canSaveAs = true,
    extraItems = [],
  }: {
    lang: string
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    canSave?: boolean
    canSaveAs?: boolean
    extraItems?: FileMenuItem[]
  } = $props()

  let open = $state(false)
  let root: HTMLDivElement
  const labels = $derived(FILE_MENU_LABELS[isLang(lang) ? lang : 'en'])
  const items = $derived<FileMenuItem[]>([
    { label: labels.open, shortcut: '⌘O', onSelect: onOpen },
    { label: labels.save, shortcut: '⌘S', disabled: !canSave, onSelect: onSave },
    { label: labels.saveAs, shortcut: '⇧⌘S', disabled: !canSaveAs, onSelect: onSaveAs },
    ...extraItems,
  ])

  // The menu takes focus itself and hears Escape wherever focus is.
  $effect(() => {
    if (!open) return
    root.querySelector<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)')?.focus()
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      open = false
      root.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')?.focus()
    }
    const onOutside = (event: PointerEvent) => {
      if (!root.contains(event.target as Node)) open = false
    }
    window.addEventListener('keydown', onEscape, true)
    window.addEventListener('pointerdown', onOutside, true)
    return () => {
      window.removeEventListener('keydown', onEscape, true)
      window.removeEventListener('pointerdown', onOutside, true)
    }
  })

  function keydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const enabled = [
      ...root.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)'),
    ]
    const at = enabled.indexOf(document.activeElement as HTMLButtonElement)
    const step = event.key === 'ArrowDown' ? 1 : -1
    enabled[(at + step + enabled.length) % enabled.length]?.focus()
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="gladoffice-file-menu" bind:this={root} onkeydown={keydown}>
  <button
    type="button"
    class="gladoffice-file-menu-trigger"
    class:open
    aria-haspopup="menu"
    aria-expanded={open}
    onclick={() => (open = !open)}>{labels.file}</button
  >
  {#if open}
    <div class="gladoffice-file-menu-panel" role="menu" aria-label={labels.file}>
      {#each items as item, index (index)}
        {#if item.separatorBefore}<div class="gladoffice-file-menu-separator"></div>{/if}
        <button
          type="button"
          role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
          aria-checked={item.checked}
          disabled={item.disabled}
          onclick={() => {
            open = false
            item.onSelect()
          }}
        >
          <span
            >{#if item.checked !== undefined}<span
                class="gladoffice-file-menu-check"
                aria-hidden="true">{item.checked ? '✓' : ''}</span
              >{/if}{item.label}</span
          >
          {#if item.shortcut}
            <span class="gladoffice-file-menu-key file-menu-key"
              >{platformShortcuts(item.shortcut, isLang(lang) ? lang : 'en')}</span
            >
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</div>
