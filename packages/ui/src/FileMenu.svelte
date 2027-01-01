<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The File menu every editor shares. -->
<script lang="ts" module>
  export interface FileMenuItem {
    label: string
    /** Mac notation (⌘O, ⇧⌘S); displayed with localized key names elsewhere. */
    shortcut?: string | undefined
    disabled?: boolean
    /** an option that is on or off: shown with a check mark (menuitemcheckbox) */
    checked?: boolean
    separatorBefore?: boolean
    /**
     * the address an item that goes somewhere opens: the item is then a link, so a
     * middle, Ctrl or ⌘ click opens it in a new tab; a plain click still runs onSelect
     */
    href?: string
    /** One submenu, used by Docs File › Export. */
    children?: FileMenuItem[]
    /** the row's `data-command`, by which tests find the command wherever its row is */
    command?: string
    onSelect: () => void
  }
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import { isLang, platformShortcuts } from '@gladoffice/i18n'
  import { fileMenuText } from './strings-file-menu'
  import type {} from './file-menu-host'
  import { placeDropdown, placeSubmenu } from './menu-position'
  import { installPopoverDismiss } from './popover-dismiss'
  import { plainClick } from './plain-click'
  import './tokens.css'
  import './file-menu.css'

  let {
    lang,
    onNew = () => window.dispatchEvent(new CustomEvent('gladoffice-new-request')),
    canNew = true,
    onOpen,
    onSave,
    onSaveAs,
    canSave = true,
    canSaveAs = true,
    viewer = false,
    extraItems = [],
    background = 'var(--accent)',
    backgroundHover = 'var(--accent-dark)',
  }: {
    lang: string
    /**
     * File › New: a blank document of this kind in a new tab. By default the shell makes
     * it (docs/spec/shell.md, New and Open with); PDF runs its own.
     */
    onNew?: () => void
    canNew?: boolean
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    canSave?: boolean
    canSaveAs?: boolean
    /**
     * A viewer's menu (docs/spec/viewers.md, The viewer frame): it never edits its file, so
     * New, Save, Rename and Version history are left out; Open, Open with and Save As stay.
     * `saves`: the one that does (the hex viewer) has no New alone.
     */
    viewer?: boolean | 'saves'
    extraItems?: FileMenuItem[]
    background?: string
    backgroundHover?: string
  } = $props()

  let open = $state(false)
  let root: HTMLDivElement
  let trigger: HTMLButtonElement
  let panel: HTMLDivElement
  let childPanel: HTMLDivElement
  let submenu = $state<number | null>(null)
  let submenuTrigger: HTMLButtonElement | undefined
  let focusSubmenu = false
  let startAtEnd = false
  const menuId = $props.id()
  const shellRequest = (type: string, detail?: unknown) => () =>
    window.dispatchEvent(new CustomEvent(type, { detail }))
  const items = $derived.by<FileMenuItem[]>(() => {
    // the shell's offer is a page global: it is read again as the menu opens
    void open
    return itemList(
      globalThis.gladofficeFileMenu ?? { app: false, fromTemplate: false, openWith: [] },
    )
  })
  const itemList = (offer: NonNullable<typeof globalThis.gladofficeFileMenu>): FileMenuItem[] => [
    // a browser keeps Ctrl+N: listed only in the app (docs/spec/shell.md, Keys a browser keeps)
    ...(viewer
      ? []
      : [
          {
            label: fileMenuText(lang, 'new'),
            command: 'file-menu.new',
            shortcut: offer.app ? '⌘N' : undefined,
            disabled: !canNew,
            onSelect: onNew,
          },
        ]),
    // New from X… directly under New: the SVG assets or the image library make a new document
    // through the same request as New from template… (shell.md, New and Open with)
    ...(!viewer && offer.newFrom
      ? [
          {
            label:
              offer.newFrom === 'asset'
                ? fileMenuText(lang, 'newFromAsset')
                : fileMenuText(lang, 'newFromImageLibrary'),
            command:
              offer.newFrom === 'asset'
                ? 'file-menu.newFromAsset'
                : 'file-menu.newFromImageLibrary',
            onSelect: shellRequest('gladoffice-new-template-request'),
          },
        ]
      : []),
    ...(!viewer && offer.fromTemplate
      ? [
          {
            label: fileMenuText(lang, 'newFromTemplate'),
            command: 'file-menu.newFromTemplate',
            onSelect: shellRequest('gladoffice-new-template-request'),
          },
        ]
      : []),
    {
      label: fileMenuText(lang, 'open'),
      command: 'file-menu.open',
      shortcut: '⌘O',
      separatorBefore: !viewer,
      onSelect: onOpen,
    },
    // a package folder (.gladdoc), in the desktop app only: the shell's offer names it
    ...(offer.openFolder
      ? [
          {
            label: offer.openFolder,
            command: 'file-menu.openFolder',
            onSelect: shellRequest('gladoffice-open-folder-request'),
          },
        ]
      : []),
    ...(offer.cloud
      ? [
          {
            label: offer.cloud.open,
            command: 'file-menu.openFromCloud',
            onSelect: shellRequest('gladoffice-open-from-cloud-request'),
          },
        ]
      : []),
    ...(offer.openWith.length > 1
      ? [
          {
            label: fileMenuText(lang, 'openWith'),
            command: 'file-menu.openWith',
            children: offer.openWith.map((choice) => ({
              label: choice.label,
              checked: choice.current,
              onSelect: choice.current
                ? () => {}
                : shellRequest('gladoffice-open-with-request', { kind: choice.kind }),
            })),
            onSelect: () => {},
          },
        ]
      : []),
    ...(viewer === true
      ? []
      : [
          {
            label: fileMenuText(lang, 'save'),
            command: 'file-menu.save',
            shortcut: '⌘S',
            disabled: !canSave,
            onSelect: onSave,
          },
        ]),
    {
      label: fileMenuText(lang, 'saveAs'),
      command: 'file-menu.saveAs',
      shortcut: '⇧⌘S',
      disabled: !canSaveAs,
      onSelect: onSaveAs,
    },
    ...(offer.cloud
      ? [
          {
            label: offer.cloud.save,
            command: 'file-menu.saveToCloud',
            disabled: !canSaveAs,
            onSelect: shellRequest('gladoffice-save-to-cloud-request'),
          },
        ]
      : []),
    // a document in a git folder: the shell saves and asks for a note (git-folder.md)
    ...(offer.saveWithNote && viewer !== true
      ? [
          {
            label: offer.saveWithNote,
            command: 'file-menu.save-with-note',
            disabled: !canSave,
            onSelect: shellRequest('gladoffice-save-with-note-request'),
          },
        ]
      : []),
    // the tab's name is the document's: the shell renames it (docs/spec/shell.md, Tabs › Names)
    ...(viewer === true
      ? []
      : [
          {
            label: fileMenuText(lang, 'rename'),
            command: 'file-menu.rename',
            onSelect: shellRequest('gladoffice-rename-request'),
          },
          // the shell keeps a version per save and names the row (docs/spec/version-history.md)
          ...(offer.versionHistory
            ? [
                {
                  label: offer.versionHistory,
                  command: 'file-menu.versions',
                  onSelect: shellRequest('gladoffice-version-history-request'),
                },
              ]
            : []),
          // the shell lists and removes hidden data (docs/spec/office-hidden-data.md, Editors)
          // from the capture Save As would write, which a still-opening editor declines
          ...(offer.inspectDocument
            ? [
                {
                  label: offer.inspectDocument,
                  command: 'file.inspect-document',
                  disabled: !canSaveAs,
                  onSelect: shellRequest('gladoffice-inspect-document-request'),
                },
              ]
            : []),
          // from the same capture (docs/spec/site-content.md, 12)
          ...(offer.publishArticle
            ? [
                {
                  label: offer.publishArticle,
                  command: 'file.publish-article',
                  disabled: !canSaveAs,
                  onSelect: shellRequest('gladoffice-publish-article-request'),
                },
              ]
            : []),
        ]),
    ...extraItems,
  ]

  const enabled = (menu = submenu === null ? panel : childPanel) => [
    ...menu.querySelectorAll<HTMLElement>(':scope > button:not(:disabled), :scope > a[href]'),
  ]

  function close(restoreFocus = false): void {
    panel.hidePopover()
    childPanel.hidePopover()
    submenu = null
    open = false
    if (restoreFocus) trigger.focus()
  }

  // Menus stay in the window (docs/spec/shell.md): the shared helpers keep the 8 px margin
  function position(): void {
    const rtl = getComputedStyle(trigger).direction === 'rtl'
    const view = { width: window.innerWidth, height: window.innerHeight }
    const at = placeDropdown(
      trigger.getBoundingClientRect(),
      { width: panel.offsetWidth, height: panel.offsetHeight },
      view,
      { rtl },
    )
    panel.style.left = `${at.left}px`
    panel.style.top = `${at.top}px`
    panel.style.maxHeight = `${at.maxHeight}px`
    if (submenu !== null && submenuTrigger) {
      // a 4 px gap beside the item (a negative overlap)
      const sub = placeSubmenu(
        submenuTrigger.getBoundingClientRect(),
        { width: childPanel.offsetWidth, height: childPanel.offsetHeight },
        view,
        { rtl, overlap: -4 },
      )
      childPanel.style.left = `${sub.left}px`
      childPanel.style.top = `${sub.top}px`
      childPanel.style.maxHeight = `${sub.maxHeight}px`
    }
  }

  $effect(() => {
    if (!open) {
      panel.hidePopover()
      return
    }
    panel.showPopover()
    untrack(position)
    const buttons = enabled(panel)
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

  $effect(() => {
    if (!open || submenu === null) {
      childPanel.hidePopover()
      return
    }
    childPanel.showPopover()
    position()
    if (focusSubmenu) enabled(childPanel)[0]?.focus()
  })

  function openSubmenu(index: number, owner: HTMLButtonElement, focus = true): void {
    submenuTrigger = owner
    focusSubmenu = focus
    if (submenu === index && focus) enabled(childPanel)[0]?.focus()
    submenu = index
  }

  function returnToParent(): void {
    submenu = null
    submenuTrigger?.focus()
  }

  function triggerKeydown(event: KeyboardEvent): void {
    // Enter still held after Save handed the focus here (QuickAccess)
    if (event.repeat && event.key === 'Enter') event.preventDefault()
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    event.stopPropagation()
    startAtEnd = event.key === 'ArrowUp'
    open = true
  }

  function menuKeydown(event: KeyboardEvent): void {
    const buttons = enabled()
    const at = buttons.indexOf(document.activeElement as HTMLElement)
    const rtl = getComputedStyle(trigger).direction === 'rtl'
    if (event.key === (rtl ? 'ArrowLeft' : 'ArrowRight') && submenu === null) {
      const button = document.activeElement as HTMLButtonElement
      const index = Number(button.dataset.submenu)
      if (!button.hasAttribute('data-submenu') || button.disabled) return
      openSubmenu(index, button)
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (event.key === (rtl ? 'ArrowRight' : 'ArrowLeft') && submenu !== null) {
      returnToParent()
      event.preventDefault()
      event.stopPropagation()
      return
    }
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
        if (submenu !== null) returnToParent()
        else close(true)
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
  {#if item.children}<svg
      class="gladoffice-file-menu-arrow"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"><path d="m4 2 4 4-4 4" fill="none" stroke="currentColor" /></svg
    >{/if}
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
    data-command="file-menu.trigger"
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
    {fileMenuText(lang, 'file')}</button
  >
  <div
    bind:this={panel}
    id={menuId}
    class="gladoffice-file-menu-panel"
    popover="manual"
    role={open ? 'menu' : undefined}
    aria-label={fileMenuText(lang, 'file')}
  >
    <!-- keyed by command: the items read again as the menu opens (another offer adds rows)
         keep each row's element, so a row command search has shown stays that row -->
    {#each items as item, index (item.command ?? index)}
      {#if item.separatorBefore}<div
          class="gladoffice-file-menu-separator"
          role="separator"
        ></div>{/if}
      {#if item.href && !item.disabled}
        <a
          href={item.href}
          role={open ? 'menuitem' : undefined}
          data-command={item.command}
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
          data-command={item.command}
          aria-haspopup={item.children ? 'menu' : undefined}
          aria-expanded={item.children ? submenu === index : undefined}
          data-submenu={item.children ? index : undefined}
          disabled={item.disabled}
          onpointerenter={(event) => {
            if (item.children && !item.disabled) openSubmenu(index, event.currentTarget, false)
            else submenu = null
          }}
          onclick={(event) => {
            if (item.children) {
              openSubmenu(index, event.currentTarget)
              return
            }
            close(true)
            item.onSelect()
          }}>{@render content(item)}</button
        >
      {/if}
    {/each}
  </div>
  <div
    bind:this={childPanel}
    class="gladoffice-file-menu-panel"
    popover="manual"
    role={open && submenu !== null ? 'menu' : undefined}
    aria-label={submenu !== null ? items[submenu]?.label : undefined}
  >
    {#each submenu !== null ? (items[submenu]?.children ?? []) : [] as item, index (index)}
      <button
        type="button"
        role={open && submenu !== null
          ? item.checked === undefined
            ? 'menuitem'
            : 'menuitemcheckbox'
          : undefined}
        aria-checked={item.checked}
        data-command={item.command}
        disabled={item.disabled}
        onclick={() => {
          close(true)
          item.onSelect()
        }}>{@render content(item)}</button
      >
    {/each}
  </div>
</div>
