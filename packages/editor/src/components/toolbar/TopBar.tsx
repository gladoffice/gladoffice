import { useRef, useState } from 'react'
import { ArrowLeft, Command, Download, Play, Redo2, Undo2 } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { useEditorConfig } from '../config'
import { IconBtn, ToolbarDivider, toast } from '../ui'
import { useT } from '../../i18n'
import { useUi } from '../uiState'

/**
 * Top chrome bar: navigation, brand, document name, history, save state and
 * the resize/export entry points.
 */
export function TopBar() {
  const t = useT()
  const config = useEditorConfig()
  const name = useEditor((s) => s.doc.name)
  const canUndo = useEditor((s) => s.past.length > 0)
  const canRedo = useEditor((s) => s.future.length > 0)
  const dirty = useEditor((s) => s.dirty)
  const undo = useEditor((s) => s.undo)
  const redo = useEditor((s) => s.redo)
  const renameDoc = useEditor((s) => s.renameDoc)
  const markSaved = useEditor((s) => s.markSaved)

  const [draft, setDraft] = useState<string | null>(null)
  const openDialog = useUi((s) => s.openDialog)
  const setPresenting = useUi((s) => s.setPresenting)
  // Escape blurs synchronously while setDraft(null) is still queued — this ref
  // makes the blur-commit see the cancellation immediately
  const cancelled = useRef(false)

  const shown = draft ?? name

  const commitName = () => {
    if (cancelled.current) {
      cancelled.current = false
      setDraft(null)
      return
    }
    if (draft === null) return
    const next = draft.trim()
    if (next && next !== name) renameDoc(next)
    setDraft(null)
  }

  const manualSave = () => {
    void config.onSave?.(useEditor.getState().doc)
    markSaved()
    toast(t('Saved'))
  }

  return (
    <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-ink-100 bg-white px-2 sm:px-3">
      {config.onBack && (
        <IconBtn label={t('Back to home')} onClick={() => config.onBack?.()}>
          <ArrowLeft size={16} />
        </IconBtn>
      )}

      {/* brand mark */}
      <div
        className="hidden shrink-0 select-none items-center gap-2 pr-1 sm:flex"
        title="Artboard"
      >
        {/* the Artboard mark (same drawing as the site favicon) */}
        <svg width="18" height="18" viewBox="0 0 64 64" aria-hidden className="shrink-0">
          <defs>
            <linearGradient id="oab-mark-bg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#2a2366" />
              <stop offset="1" stopColor="#0f0c29" />
            </linearGradient>
            <linearGradient id="oab-mark-ink" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" stopColor="#6d6bff" />
              <stop offset=".5" stopColor="#ff4fa3" />
              <stop offset="1" stopColor="#ffc24b" />
            </linearGradient>
          </defs>
          <rect width="64" height="64" rx="15" fill="url(#oab-mark-bg)" />
          <path
            d="M13 23V13h10M41 13h10v10M51 41v10H41M23 51H13V41"
            fill="none"
            stroke="#fff"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M17 44c9 0 10-11 16-14s13-1 15-11"
            fill="none"
            stroke="url(#oab-mark-ink)"
            strokeWidth="9"
            strokeLinecap="round"
          />
        </svg>
        <span className="hidden text-sm font-bold tracking-tight text-ink-900 lg:inline">
          Artboard
        </span>
      </div>

      <span className="hidden sm:contents">
        <ToolbarDivider />
      </span>

      {/* document name — borderless inline rename */}
      <input
        value={shown}
        title={t('Rename design')}
        aria-label={t('Design name')}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitName}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            cancelled.current = true
            ;(e.target as HTMLInputElement).blur()
          }
        }}
        className="h-8 min-w-0 max-w-56 shrink rounded-lg border border-transparent bg-transparent px-2 text-sm font-medium text-ink-900 outline-none transition-colors hover:border-ink-200 focus:border-brand-400"
        style={{ width: `${Math.min(28, Math.max(8, shown.length + 2))}ch` }}
      />

      <IconBtn label={t('Undo (Ctrl+Z)')} disabled={!canUndo} onClick={() => undo()}>
        <Undo2 size={16} />
      </IconBtn>
      <IconBtn label={t('Redo (Ctrl+Shift+Z)')} disabled={!canRedo} onClick={() => redo()}>
        <Redo2 size={16} />
      </IconBtn>

      {/* right cluster */}
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => openDialog('commands')}
          title={t('Search all commands (Ctrl+K)')}
          className="hidden h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-ink-400 transition-colors hover:bg-ink-50 hover:text-ink-700 md:flex"
        >
          <Command size={14} />
          <span className="hidden xl:inline">{t('Commands')}</span>
          <kbd className="hidden rounded border border-ink-200 px-1 text-[10px] font-semibold text-ink-400 xl:inline">
            Ctrl K
          </kbd>
        </button>

        <button
          type="button"
          onClick={manualSave}
          title={
            dirty
              ? t('You have unsaved changes — click to save now')
              : t('All changes saved — click to save again')
          }
          className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-ink-400 transition-colors hover:bg-ink-50 hover:text-ink-600"
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${dirty ? 'bg-amber-500' : 'bg-emerald-500'}`}
          />
          <span className="hidden sm:inline">{dirty ? t('Unsaved changes') : t('Saved')}</span>
        </button>

        <button
          type="button"
          title={t('Resize design')}
          onClick={() => openDialog('resize')}
          className="hidden h-8 shrink-0 rounded-lg border border-ink-200 px-3 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 sm:block"
        >
          {t('Resize')}
        </button>

        <button
          type="button"
          title={t('Present full screen (Ctrl+Alt+P)')}
          aria-label={t('Present')}
          onClick={() => setPresenting(true)}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50"
        >
          <Play size={13} />
          <span className="hidden lg:inline">{t('Present')}</span>
        </button>

        <button
          type="button"
          title={t('Export design')}
          aria-label={t('Export')}
          onClick={() => openDialog('export')}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-brand-700"
        >
          <Download size={14} />
          <span className="hidden sm:inline">{t('Export')}</span>
        </button>
      </div>
    </header>
  )
}
