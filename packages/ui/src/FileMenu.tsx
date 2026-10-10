// SPDX-License-Identifier: Apache-2.0
import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { platformShortcuts, type Lang } from '@gladoffice/i18n'
import { useDismissablePopover } from './use-dismissable-popover'
import { FILE_MENU_LABELS } from './strings-file-menu'
import './file-menu.css'

export interface FileMenuItem {
  label: string
  /** Mac notation (⌘O, ⇧⌘S); shown as Ctrl+O / Ctrl+Shift+S elsewhere. */
  shortcut?: string
  disabled?: boolean
  separatorBefore?: boolean
  onSelect: () => void
}

export interface FileMenuProps {
  lang: Lang
  onSave: () => void
  onSaveAs: () => void
  /** Defaults to asking the suite to open a file. */
  onOpen?: () => void
  canSave?: boolean
  canSaveAs?: boolean
  /** Editor-specific commands listed after Save As (export, print…). */
  extraItems?: FileMenuItem[]
  /** Extra classes so an editor can keep its own File tab styling. */
  className?: string
  triggerClassName?: string
  panelClassName?: string
}

/** The File menu every editor shares: Open, Save and Save As, plus extras. */
export function FileMenu(p: FileMenuProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useDismissablePopover(open, () => setOpen(false), { inside: () => [root.current] })
  // Editors keep focus in the document when their ribbon is pressed, so the
  // menu takes focus itself and listens for Escape wherever focus is.
  useEffect(() => {
    if (!open) return
    root.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus()
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      root.current?.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')?.focus()
    }
    window.addEventListener('keydown', onEscape, true)
    return () => window.removeEventListener('keydown', onEscape, true)
  }, [open])
  const labels = FILE_MENU_LABELS[p.lang] ?? FILE_MENU_LABELS.en
  const items: FileMenuItem[] = [
    {
      label: labels.open,
      shortcut: '⌘O',
      onSelect: p.onOpen ?? (() => window.dispatchEvent(new CustomEvent('gladoffice-open-request'))),
    },
    { label: labels.save, shortcut: '⌘S', disabled: p.canSave === false, onSelect: p.onSave },
    {
      label: labels.saveAs,
      shortcut: '⇧⌘S',
      disabled: p.canSaveAs === false,
      onSelect: p.onSaveAs,
    },
    ...(p.extraItems ?? []),
  ]
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const enabled = [
        ...(root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ??
          []),
      ]
      const at = enabled.indexOf(document.activeElement as HTMLButtonElement)
      const step = event.key === 'ArrowDown' ? 1 : -1
      enabled[(at + step + enabled.length) % enabled.length]?.focus()
    }
  }
  return (
    <div className={`gladoffice-file-menu ${p.className ?? ''}`} ref={root} onKeyDown={onKeyDown}>
      <button
        type="button"
        className={`gladoffice-file-menu-trigger ${p.triggerClassName ?? ''} ${open ? 'open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {labels.file}
      </button>
      {open && (
        <div
          className={`gladoffice-file-menu-panel ${p.panelClassName ?? ''}`}
          role="menu"
          aria-label={labels.file}
        >
          {items.map((item, index) => (
            <Fragment key={index}>
              {item.separatorBefore && <div className="gladoffice-file-menu-separator" />}
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false)
                  item.onSelect()
                }}
              >
                <span>{item.label}</span>
                {item.shortcut && (
                  <span className="gladoffice-file-menu-key file-menu-key">
                    {platformShortcuts(item.shortcut)}
                  </span>
                )}
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  )
}
