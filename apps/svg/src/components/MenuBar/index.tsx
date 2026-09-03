import { useCallback, useEffect, useRef, useState } from 'react'
import { ExportDialog } from '../ExportDialog'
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
import { usePlaybackStore } from '../../store/playback'
import {
  createNewProject,
  importLottieFile,
  openDocumentFile,
  saveProjectFile,
} from '../../utils/file-operations'

interface MenuAction {
  label: string
  shortcut?: string
  disabled?: boolean
  danger?: boolean
  run(): void
}

type MenuEntry = MenuAction | 'separator'
type OpenMenu = 'file' | 'edit' | null

function MenuPopover({ actions, close }: { actions: MenuEntry[]; close(): void }) {
  return (
    <div className="menu-popover" role="menu">
      {actions.map((action, index) => action === 'separator'
        ? <div className="menu-separator" role="separator" key={`separator-${index}`} />
        : (
            <button
              type="button"
              role="menuitem"
              className={action.danger ? 'is-danger' : undefined}
              disabled={action.disabled}
              key={action.label}
              onClick={() => {
                action.run()
                close()
              }}
            >
              <span>{action.label}</span>
              {action.shortcut && <kbd>{action.shortcut}</kbd>}
            </button>
          ))}
    </div>
  )
}

export function MenuBar() {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const menuRef = useRef<HTMLElement>(null)
  const projectInput = useRef<HTMLInputElement>(null)
  const svgInput = useRef<HTMLInputElement>(null)
  const lottieInput = useRef<HTMLInputElement>(null)
  const project = useDocumentStore((state) => state.project)
  const selectedIds = useSelectionStore((state) => state.selectedIds)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const hasGroups = selectedIds.some((id) => project.nodes[id]?.type === 'group')
  const closeExport = useCallback(() => setExportOpen(false), [])

  useEffect(() => {
    if (!openMenu) return
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpenMenu(null)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [openMenu])

  const fileActions: MenuEntry[] = [
    { label: 'New', run: createNewProject },
    { label: 'Open Project…', run: () => projectInput.current?.click() },
    { label: 'Save Project', run: () => saveProjectFile(project) },
    'separator',
    { label: 'Import SVG…', run: () => svgInput.current?.click() },
    { label: 'Import Lottie…', run: () => lottieInput.current?.click() },
    { label: 'Export…', run: () => setExportOpen(true) },
  ]

  const editActions: MenuEntry[] = [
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
    { label: 'Delete', shortcut: 'Delete', disabled: selectedIds.length === 0, danger: true, run: deleteSelection },
    'separator',
    { label: 'Group', shortcut: 'Ctrl+G', disabled: selectedIds.length === 0, run: groupSelection },
    { label: 'Ungroup', shortcut: 'Ctrl+Shift+G', disabled: !hasGroups, run: ungroupSelection },
  ]

  return (
    <>
      <header className="menu-bar">
        <div className="brand-cluster">
          <div className="app-title" aria-label="Application name">
            <svg className="app-mark" viewBox="0 0 20 20" aria-hidden="true">
              <rect x="1" y="1" width="18" height="18" rx="5" />
              <path d="M6.5 5.5 14 10l-7.5 4.5Z" />
            </svg>
            <span>SVG Motion</span>
          </div>
          <nav className="menu-items" aria-label="Application menu" ref={menuRef}>
            <div className="menu-wrap">
              <button
                className={`menu-button${openMenu === 'file' ? ' is-open' : ''}`}
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'file'}
                onClick={() => setOpenMenu((value) => value === 'file' ? null : 'file')}
              >
                File
              </button>
              {openMenu === 'file' && <MenuPopover actions={fileActions} close={() => setOpenMenu(null)} />}
            </div>
            <div className="menu-wrap">
              <button
                className={`menu-button${openMenu === 'edit' ? ' is-open' : ''}`}
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'edit'}
                onClick={() => setOpenMenu((value) => value === 'edit' ? null : 'edit')}
              >
                Edit
              </button>
              {openMenu === 'edit' && <MenuPopover actions={editActions} close={() => setOpenMenu(null)} />}
            </div>
            <button className="menu-button" type="button">View</button>
            <button className="menu-button" type="button">Help</button>
          </nav>
        </div>
        <div className="document-name">
          <strong>{project.name}</strong>
          <span className="dirty-dot is-hidden" title="Unsaved changes" aria-hidden="true" />
        </div>
        <div className="topbar-actions">
          <span className="language-chip">English</span>
          <button
            className="export-button"
            type="button"
            onClick={() => setExportOpen(true)}
          >
            Export…
          </button>
        </div>
        <input
          ref={projectInput}
          type="file"
          accept=".svgmotion.json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void openDocumentFile(file)
            event.target.value = ''
          }}
        />
        <input
          ref={svgInput}
          type="file"
          accept=".svg,image/svg+xml"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void openDocumentFile(file)
            event.target.value = ''
          }}
        />
        <input
          ref={lottieInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void importLottieFile(file)
            event.target.value = ''
          }}
        />
      </header>
      {exportOpen && (
        <ExportDialog
          project={project}
          currentTime={currentTime}
          onClose={closeExport}
        />
      )}
    </>
  )
}
