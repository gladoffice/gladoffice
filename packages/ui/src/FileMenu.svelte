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
    /**
     * the address an item that goes somewhere opens: the item is then a link, so a
     * middle, Ctrl or ⌘ click opens it in a new tab; a plain click still runs onSelect
     */
    href?: string
    onSelect: () => void
  }
</script>

<script lang="ts">
  import { isLang, platformShortcuts } from '@gladoffice/i18n'
  import { FILE_MENU_LABELS } from './strings-file-menu'
  import { installPopoverDismiss } from './popover-dismiss'
  import { plainClick } from './plain-click'
  import './tokens.css'
  import './file-menu.css'

  let {
    lang,
    onOpen,
    onSave,
    onSaveAs,
    canSave = true,
    canSaveAs = true,
    extraItems = [],
    background = 'var(--accent)',
    backgroundHover = 'var(--accent-dark)',
  }: {
    lang: string
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    canSave?: boolean
    canSaveAs?: boolean
    extraItems?: FileMenuItem[]
    background?: string
    backgroundHover?: string
  } = $props()

  let open = $state(false)
  let root: HTMLDivElement
  let trigger: HTMLButtonElement
  let panel: HTMLDivElement
  let startAtEnd = false
  const menuId = $props.id()
  const labels = $derived(FILE_MENU_LABELS[isLang(lang) ? lang : 'en'])
  const items = $derived<FileMenuItem[]>([
    { label: labels.open, shortcut: '⌘O', onSelect: onOpen },
    { label: labels.save, shortcut: '⌘S', disabled: !canSave, onSelect: onSave },
    { label: labels.saveAs, shortcut: '⇧⌘S', disabled: !canSaveAs, onSelect: onSaveAs },
    ...extraItems,
  ])

  const enabled = () => [
    ...panel.querySelectorAll<HTMLElement>(':scope > button:not(:disabled), :scope > a[href]'),
  ]

  function close(restoreFocus = false): void {
    panel.hidePopover()
    open = false
    if (restoreFocus) trigger.focus()
  }

  function position(): void {
    const rect = trigger.getBoundingClientRect()
    const top = rect.bottom + 4
    const left =
      getComputedStyle(trigger).direction === 'rtl' ? rect.right - panel.offsetWidth : rect.left
    panel.style.left = `${Math.max(0, Math.min(left, window.innerWidth - panel.offsetWidth))}px`
    panel.style.top = `${top}px`
    panel.style.maxHeight = `${Math.max(0, window.innerHeight - top - 6)}px`
  }

  $effect(() => {
    if (!open) {
      panel.hidePopover()
      return
    }
    panel.showPopover()
    position()
    const buttons = enabled()
    ;(startAtEnd ? buttons.at(-1) : buttons[0])?.focus()
    const dismiss = installPopoverDismiss(() => close(), { inside: () => [root] })
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    // The open menu owns navigation even if an editor refocuses its hidden input.
    window.addEventListener('keydown', menuKeydown, true)
    return () => {
      dismiss()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('keydown', menuKeydown, true)
    }
  })

  function triggerKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    event.stopPropagation()
    startAtEnd = event.key === 'ArrowUp'
    open = true
  }

  function menuKeydown(event: KeyboardEvent): void {
    const buttons = enabled()
    const at = buttons.indexOf(document.activeElement as HTMLElement)
    switch (event.key) {
      case 'ArrowDown':
        buttons[(at + 1) % buttons.length]?.focus()
        break
      case 'ArrowUp':
        buttons[(Math.max(at, 0) - 1 + buttons.length) % buttons.length]?.focus()
        break
      case 'Home':
        buttons[0]?.focus()
        break
      case 'End':
        buttons.at(-1)?.focus()
        break
      case 'Escape':
        close(true)
        break
      case 'Tab':
        close(true)
        // Continue normal traversal from the trigger, outside the closed menu.
        event.stopPropagation()
        return
      default:
        return
    }
    event.preventDefault()
    event.stopPropagation()
  }
</script>

{#snippet content(item: FileMenuItem)}
  <span class="gladoffice-file-menu-label"
    >{#if item.checked !== undefined}<span class="gladoffice-file-menu-check" aria-hidden="true"
        >{item.checked ? '✓' : ''}</span
      >{/if}{item.label}</span
  >
  {#if item.shortcut}
    <span class="gladoffice-file-menu-key"
      >{platformShortcuts(item.shortcut, isLang(lang) ? lang : 'en')}</span
    >
  {/if}
{/snippet}

<div
  class="gladoffice-file-menu"
  bind:this={root}
  style:--file-menu-background={background}
  style:--file-menu-background-hover={backgroundHover}
>
  <button
    bind:this={trigger}
    type="button"
    class="gladoffice-file-menu-trigger"
    class:open
    aria-haspopup="menu"
    aria-controls={menuId}
    aria-expanded={open}
    onkeydown={triggerKeydown}
    onclick={() => {
      startAtEnd = false
      open = !open
    }}
  >
    {labels.file}</button
  >
  <div
    bind:this={panel}
    id={menuId}
    class="gladoffice-file-menu-panel"
    popover="manual"
    role={open ? 'menu' : undefined}
    aria-label={labels.file}
  >
    {#each items as item, index (index)}
      {#if item.separatorBefore}<div
          class="gladoffice-file-menu-separator"
          role="separator"
        ></div>{/if}
      {#if item.href && !item.disabled}
        <a
          href={item.href}
          role={open ? 'menuitem' : undefined}
          onclick={(event) => {
            // a Ctrl or ⌘ click opens a new tab and leaves focus where the browser puts it
            const plain = plainClick(event)
            close(plain)
            if (!plain) return
            event.preventDefault()
            item.onSelect()
          }}>{@render content(item)}</a
        >
      {:else}
        <button
          type="button"
          role={open ? (item.checked === undefined ? 'menuitem' : 'menuitemcheckbox') : undefined}
          aria-checked={item.checked}
          disabled={item.disabled}
          onclick={() => {
            close(true)
            item.onSelect()
          }}>{@render content(item)}</button
        >
      {/if}
    {/each}
  </div>
</div>
