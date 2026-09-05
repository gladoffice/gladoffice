import { useCallback, useEffect, useRef, useState } from 'react'
import { ExportDialog } from '../ExportDialog'
import { ShortcutsModal } from '../ShortcutsModal'
import { chooseLocale, getLocale, getRegisteredLocales, t } from '../../i18n'
import { useDocumentStore } from '../../store/document'
import {
  canConvertSelectionToPath,
  convertSelectionToPath,
  copySelection,
  deleteSelection,
  duplicateSelection,
  groupSelection,
  hasClipboardContent,
  pasteClipboard,
  ungroupSelection,
} from '../../store/editor-actions'
import { enterMode, useModeStore } from '../../store/mode'
import { useSelectionStore } from '../../store/selection'
import { usePlaybackStore } from '../../store/playback'
import {
  createNewProject,
  importLottieDocument,
  importSvgDocument,
  openDocument,
  openSampleProject,
  saveProject,
  saveProjectAs,
} from '../../utils/file-operations'

interface MenuAction {
  label: string
  shortcut?: string
  disabled?: boolean
  danger?: boolean
  /** Present on radio items only; the checked one carries the mark. */
  checked?: boolean
  run(): void
}

type MenuEntry = MenuAction | 'separator'
type OpenMenu = 'file' | 'edit' | 'view' | 'help' | null

function isEditableTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || (target instanceof HTMLElement && target.isContentEditable)
}

function MenuPopover({ actions, close }: { actions: MenuEntry[]; close(): void }) {
  return (
    <div className="menu-popover" role="menu">
      {actions.map((action, index) => action === 'separator'
        ? <div className="menu-separator" role="separator" key={`separator-${index}`} />
        : (
            <button
              type="button"
              role={action.checked === undefined ? 'menuitem' : 'menuitemradio'}
              aria-checked={action.checked}
              className={action.danger ? 'is-danger' : undefined}
              disabled={action.disabled}
              key={action.label}
              onClick={() => {
                action.run()
                close()
              }}
            >
              <span className="menu-item-label">
                {action.checked !== undefined && (
                  <span className="menu-radio-mark" aria-hidden="true">{action.checked ? '\u2713' : ''}</span>
                )}
                {action.label}
              </span>
              {action.shortcut && <kbd>{action.shortcut}</kbd>}
            </button>
          ))}
    </div>
  )
}

export function MenuBar() {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const menuRef = useRef<HTMLElement>(null)
  const project = useDocumentStore((state) => state.project)
  const dirty = useDocumentStore((state) => state.isDirty())
  const selectedIds = useSelectionStore((state) => state.selectedIds)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const mode = useModeStore((state) => state.mode)
  const hasGroups = selectedIds.some((id) => project.nodes[id]?.type === 'group')
  const convertible = canConvertSelectionToPath()
  const closeExport = useCallback(() => setExportOpen(false), [])
  const closeShortcuts = useCallback(() => setShortcutsOpen(false), [])

  useEffect(() => {
    if (!openMenu) return
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpenMenu(null)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [openMenu])

  useEffect(() => {
    const openShortcuts = (event: KeyboardEvent) => {
      if (event.key !== '?' || isEditableTarget(event.target)) return
      event.preventDefault()
      setOpenMenu(null)
      setShortcutsOpen(true)
    }
    window.addEventListener('keydown', openShortcuts)
    return () => window.removeEventListener('keydown', openShortcuts)
  }, [])

  const fileActions: MenuEntry[] = [
    { label: t('menu.file.new'), run: createNewProject },
    { label: t('menu.file.open'), run: () => void openDocument() },
    { label: t('menu.file.openSample'), run: openSampleProject },
    'separator',
    { label: t('menu.file.save'), shortcut: t('shortcuts.keys.save'), run: () => void saveProject() },
    { label: t('menu.file.saveAs'), shortcut: t('shortcuts.keys.saveAs'), run: () => void saveProjectAs() },
    'separator',
    { label: t('menu.file.importSvg'), run: () => void importSvgDocument() },
    { label: t('menu.file.importLottie'), run: () => void importLottieDocument() },
    { label: t('menu.file.export'), run: () => setExportOpen(true) },
  ]

  const editActions: MenuEntry[] = [
    {
      label: t('menu.edit.undo'), shortcut: t('shortcuts.keys.undo'), disabled: !useDocumentStore.getState().canUndo(),
      run: () => useDocumentStore.getState().undo(),
    },
    {
      label: t('menu.edit.redo'), shortcut: t('shortcuts.keys.redo'), disabled: !useDocumentStore.getState().canRedo(),
      run: () => useDocumentStore.getState().redo(),
    },
    'separator',
    { label: t('menu.edit.copy'), shortcut: t('shortcuts.keys.copy'), disabled: selectedIds.length === 0, run: copySelection },
    { label: t('menu.edit.paste'), shortcut: t('shortcuts.keys.paste'), disabled: !hasClipboardContent(), run: pasteClipboard },
    { label: t('menu.edit.duplicate'), shortcut: t('shortcuts.keys.duplicate'), disabled: selectedIds.length === 0, run: duplicateSelection },
    { label: t('menu.edit.delete'), shortcut: t('shortcuts.keys.delete'), disabled: selectedIds.length === 0, danger: true, run: deleteSelection },
    'separator',
    { label: t('menu.edit.group'), shortcut: t('shortcuts.keys.group'), disabled: selectedIds.length === 0, run: groupSelection },
    { label: t('menu.edit.ungroup'), shortcut: t('shortcuts.keys.ungroup'), disabled: !hasGroups, run: ungroupSelection },
    'separator',
    {
      label: t('menu.edit.convertToPath'),
      shortcut: t('shortcuts.keys.convertToPath'),
      disabled: !convertible,
      run: convertSelectionToPath,
    },
  ]
  const viewActions: MenuEntry[] = [
    {
      label: t('menu.view.designMode'),
      shortcut: t('shortcuts.keys.toggleMode'),
      checked: mode === 'design',
      run: () => enterMode('design'),
    },
    {
      label: t('menu.view.animateMode'),
      shortcut: t('shortcuts.keys.toggleMode'),
      checked: mode === 'animate',
      run: () => enterMode('animate'),
    },
    'separator',
    { label: t('menu.view.language'), disabled: true, run: () => undefined },
    ...getRegisteredLocales().map((code): MenuAction => ({
      label: t(`locale.${code}`),
      disabled: code === getLocale(),
      run: () => chooseLocale(code),
    })),
  ]
  const helpActions: MenuEntry[] = [{
    label: t('menu.help.shortcuts'),
    shortcut: t('shortcuts.keys.open'),
    run: () => setShortcutsOpen(true),
  }]

  return (
    <>
      <header className="menu-bar">
        <div className="brand-cluster">
          <div className="app-title" aria-label={t('app.applicationName')}>
            <svg className="app-mark" viewBox="0 0 20 20" aria-hidden="true">
              <rect x="1" y="1" width="18" height="18" rx="5" />
              <path d="M6.5 5.5 14 10l-7.5 4.5Z" />
            </svg>
            <span>{t('app.name')}</span>
          </div>
          <nav className="menu-items" aria-label={t('app.applicationMenu')} ref={menuRef}>
            <div className="menu-wrap">
              <button
                className={`menu-button${openMenu === 'file' ? ' is-open' : ''}`}
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'file'}
                onClick={() => setOpenMenu((value) => value === 'file' ? null : 'file')}
              >
                {t('menu.file')}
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
                {t('menu.edit')}
              </button>
              {openMenu === 'edit' && <MenuPopover actions={editActions} close={() => setOpenMenu(null)} />}
            </div>
            <div className="menu-wrap">
              <button
                className={`menu-button${openMenu === 'view' ? ' is-open' : ''}`}
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'view'}
                onClick={() => setOpenMenu((value) => value === 'view' ? null : 'view')}
              >
                {t('menu.view')}
              </button>
              {openMenu === 'view' && <MenuPopover actions={viewActions} close={() => setOpenMenu(null)} />}
            </div>
            <div className="menu-wrap">
              <button
                className={`menu-button${openMenu === 'help' ? ' is-open' : ''}`}
                type="button"
                aria-haspopup="menu"
                aria-expanded={openMenu === 'help'}
                onClick={() => setOpenMenu((value) => value === 'help' ? null : 'help')}
              >
                {t('menu.help')}
              </button>
              {openMenu === 'help' && <MenuPopover actions={helpActions} close={() => setOpenMenu(null)} />}
            </div>
          </nav>
        </div>
        <div className="document-name">
          <strong>{project.name}</strong>
          <span
            className={dirty ? 'dirty-dot' : 'dirty-dot is-hidden'}
            title={t('app.unsavedChanges')}
            aria-hidden={!dirty}
          />
        </div>
        <div className="topbar-actions">
          <span className="language-chip">{t(`locale.${getLocale()}`)}</span>
          <div className="mode-switch" role="radiogroup" aria-label={t('mode.switch')}>
            {(['design', 'animate'] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={mode === option}
                className={mode === option ? 'is-active' : undefined}
                onClick={() => enterMode(option)}
              >
                {t(`mode.${option}`)}
              </button>
            ))}
          </div>
          <button
            className="export-button"
            type="button"
            onClick={() => setExportOpen(true)}
          >
            {t('menu.file.export')}
          </button>
        </div>
      </header>
      {exportOpen && (
        <ExportDialog
          project={project}
          currentTime={currentTime}
          onClose={closeExport}
        />
      )}
      {shortcutsOpen && <ShortcutsModal onClose={closeShortcuts} />}
    </>
  )
}
