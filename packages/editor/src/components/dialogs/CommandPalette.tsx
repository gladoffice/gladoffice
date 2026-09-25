import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Search } from 'lucide-react'
import { useT } from '../../i18n'
import { useUi } from '../uiState'
import { buildCommands, matchCommand, type Command } from './commands'
import { Modal } from '../ui'

/** Ctrl+K: search and run any editor command. */
export function CommandPalette() {
  const open = useUi((s) => s.dialog === 'commands')
  if (!open) return null
  return <PaletteBody />
}

function PaletteBody() {
  const t = useT()
  const openDialog = useUi((s) => s.openDialog)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const commands = useMemo(() => buildCommands().filter((c) => !c.when || c.when()), [])
  const results = useMemo(
    () => commands.filter((c) => matchCommand(c, query, t)),
    [commands, query, t],
  )

  useEffect(() => setActive(0), [query])
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const close = () => openDialog(null)
  const run = (c: Command | undefined) => {
    if (!c) return
    close()
    // let the palette unmount before commands that open other dialogs
    requestAnimationFrame(() => c.run())
  }

  let lastGroup = ''
  return createPortal(
    <div
      className="fixed inset-0 z-[92] flex items-start justify-center bg-ink-950/30 px-4 pt-[12vh]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Commands')}
        className="oab-pop flex max-h-[70vh] w-full max-w-[520px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <label className="flex items-center gap-2.5 border-b border-ink-100 px-4">
          <Search size={16} className="shrink-0 text-ink-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Type a command — “text”, “align”, “export”…')}
            aria-label={t('Search commands')}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActive((i) => Math.min(results.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActive((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                run(results[active])
              } else if (e.key === 'Escape') {
                e.preventDefault()
                close()
              }
            }}
            className="h-12 w-full bg-transparent text-[15px] text-ink-900 outline-none placeholder:text-ink-400"
          />
        </label>
        <div ref={listRef} className="oab-scroll min-h-0 flex-1 overflow-y-auto py-1.5">
          {results.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-ink-400">
              {t('No matching commands')}
            </p>
          )}
          {results.map((c, i) => {
            const header = c.group !== lastGroup
            lastGroup = c.group
            return (
              <div key={c.id}>
                {header && (
                  <div className="px-4 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-ink-400">
                    {t(c.group)}
                  </div>
                )}
                <button
                  type="button"
                  data-index={i}
                  onPointerMove={() => setActive(i)}
                  onClick={() => run(c)}
                  className={`flex w-full items-center justify-between gap-4 px-4 py-2 text-left text-sm ${
                    i === active ? 'bg-brand-50 text-brand-700' : 'text-ink-800'
                  }`}
                >
                  <span>{t(c.label)}</span>
                  {c.shortcut && (
                    <kbd className="rounded border border-ink-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-ink-500">
                      {c.shortcut}
                    </kbd>
                  )}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>,
    document.body,
  )
}

const SHORTCUT_GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'Insert',
    rows: [
      ['T', 'Add text'],
      ['R', 'Add rectangle'],
      ['C', 'Add circle'],
      ['L', 'Add line'],
    ],
  },
  {
    title: 'Edit',
    rows: [
      ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
      ['Ctrl+C / Ctrl+X / Ctrl+V', 'Copy / cut / paste'],
      ['Ctrl+D', 'Duplicate'],
      ['Alt + drag', 'Duplicate while moving'],
      ['Ctrl+Alt+C / Ctrl+Alt+V', 'Copy style / paste style'],
      ['Del', 'Delete'],
      ['Ctrl+A', 'Select all'],
      ['Ctrl+G / Ctrl+Shift+G', 'Group / ungroup'],
      ['Double-click', 'Edit text, crop image, fill photo frame'],
      ['Esc', 'Deselect / finish editing'],
    ],
  },
  {
    title: 'Arrange',
    rows: [
      ['← ↑ → ↓', 'Nudge 1px'],
      ['Shift + arrows', 'Nudge 10px'],
      ['Shift + drag', 'Move along one axis'],
      ['Ctrl + drag', 'Move without snapping'],
      ['Ctrl+] / Ctrl+[', 'Bring forward / send backward'],
      ['Ctrl+Shift+] / Ctrl+Shift+[', 'Bring to front / send to back'],
    ],
  },
  {
    title: 'View',
    rows: [
      ['Ctrl + scroll / pinch', 'Zoom'],
      ['Space + drag / two fingers', 'Pan'],
      ['Ctrl+= / Ctrl+-', 'Zoom in / out'],
      ['Ctrl+0', 'Fit page to screen'],
      ['Ctrl+Alt+P', 'Present'],
      ['Ctrl+K', 'All commands'],
      ['?', 'This list'],
    ],
  },
]

/** "?" — the keyboard cheat sheet */
export function ShortcutsDialog() {
  const t = useT()
  const open = useUi((s) => s.dialog === 'shortcuts')
  const openDialog = useUi((s) => s.openDialog)
  return (
    <Modal open={open} onClose={() => openDialog(null)} title={t('Keyboard shortcuts')} width={640}>
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {SHORTCUT_GROUPS.map((g) => (
          <div key={g.title}>
            <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-400">
              {t(g.title)}
            </h3>
            <dl className="flex flex-col gap-1">
              {g.rows.map(([keys, label]) => (
                <div key={keys} className="flex items-center justify-between gap-3 text-xs">
                  <dt className="text-ink-700">{t(label)}</dt>
                  <dd>
                    <kbd className="whitespace-nowrap rounded border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-[10px] font-semibold text-ink-600">
                      {t(keys)}
                    </kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <p className="mt-5 text-[11px] text-ink-400">
        {t('On a Mac, use ⌘ for Ctrl and ⌥ for Alt.')}
      </p>
    </Modal>
  )
}
