import { useEffect, useRef, useState } from 'react'
import { useDocumentStore } from '../../store/document'
import {
  copySelection,
  deleteSelection,
  duplicateSelection,
  groupSelection,
  hasClipboardContent,
  pasteClipboard,
  ungroupSelection,
} from '../../store/editor-actions'
import { useSelectionStore } from '../../store/selection'

interface MenuAction {
  label: string
  shortcut: string
  disabled?: boolean
  run(): void
}

export function MenuBar() {
  const [open, setOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const project = useDocumentStore((state) => state.project)
  const selectedIds = useSelectionStore((state) => state.selectedIds)
  const hasGroups = selectedIds.some((id) => project.nodes[id]?.type === 'group')

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])

  const actions: Array<MenuAction | 'separator'> = [
    {
      label: 'Undo', shortcut: 'Ctrl+Z', disabled: !useDocumentStore.getState().canUndo(),
      run: () => useDocumentStore.getState().undo(),
    },
    {
      label: 'Redo', shortcut: 'Ctrl+Shift+Z', disabled: !useDocumentStore.getState().canRedo(),
      run: () => useDocumentStore.getState().redo(),
    },
    'separator',
    { label: 'Copy', shortcut: 'Ctrl+C', disabled: selectedIds.length === 0, run: copySelection },
    { label: 'Paste', shortcut: 'Ctrl+V', disabled: !hasClipboardContent(), run: pasteClipboard },
    { label: 'Duplicate', shortcut: 'Ctrl+D', disabled: selectedIds.length === 0, run: duplicateSelection },
    { label: 'Delete', shortcut: 'Delete', disabled: selectedIds.length === 0, run: deleteSelection },
    'separator',
    { label: 'Group', shortcut: 'Ctrl+G', disabled: selectedIds.length === 0, run: groupSelection },
    { label: 'Ungroup', shortcut: 'Ctrl+Shift+G', disabled: !hasGroups, run: ungroupSelection },
  ]

  return (
    <header className="menu-bar">
      <div className="app-title" aria-label="Application name">
        <span className="app-mark" aria-hidden="true" />
        <span>SVG Motion</span>
      </div>
      <nav className="menu-items" aria-label="Application menu">
        <button className="menu-button" type="button">File</button>
        <div className="menu-wrap" ref={menuRef}>
          <button
            className={`menu-button${open ? ' is-open' : ''}`}
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            Edit
          </button>
          {open && (
            <div className="menu-popover" role="menu">
              {actions.map((action, index) => action === 'separator'
                ? <div className="menu-separator" role="separator" key={`separator-${index}`} />
                : (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={action.disabled}
                      key={action.label}
                      onClick={() => {
                        action.run()
                        setOpen(false)
                      }}
                    >
                      <span>{action.label}</span>
                      <kbd>{action.shortcut}</kbd>
                    </button>
                  ))}
            </div>
          )}
        </div>
        <button className="menu-button" type="button">View</button>
      </nav>
    </header>
  )
}
