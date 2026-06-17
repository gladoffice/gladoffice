import { useRef, useState } from 'react'
import { ArrowLeft, Download, Redo2, Undo2 } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { useEditorConfig } from '../config'
import { IconBtn, ToolbarDivider, toast } from '../ui'
import { useT } from '../../i18n'
import { ExportDialog } from '../dialogs/ExportDialog'
import { ResizeDialog } from '../dialogs/ResizeDialog'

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
  const [resizeOpen, setResizeOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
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
    <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-ink-100 bg-white px-3">
      {config.onBack && (
        <IconBtn label={t('Back to home')} onClick={() => config.onBack?.()}>
          <ArrowLeft size={16} />
        </IconBtn>
      )}

      {/* brand mark */}
      <div className="flex shrink-0 select-none items-center gap-2 pr-1" title="Artboard">
        <span className="h-4 w-4 shrink-0 rounded bg-gradient-to-br from-brand-500 to-pink-400 shadow-sm" />
        <span className="hidden text-sm font-bold tracking-tight text-ink-900 lg:inline">
          Artboard
        </span>
      </div>

      <ToolbarDivider />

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
        className="h-8 max-w-56 shrink rounded-lg border border-transparent bg-transparent px-2 text-sm font-medium text-ink-900 outline-none transition-colors hover:border-ink-200 focus:border-brand-400"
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
          {dirty ? t('Unsaved changes') : t('Saved')}
        </button>

        <button
          type="button"
          title={t('Resize design')}
          onClick={() => setResizeOpen(true)}
          className="h-8 shrink-0 rounded-lg border border-ink-200 px-3 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50"
        >
          {t('Resize')}
        </button>

        <button
          type="button"
          title={t('Export design')}
          onClick={() => setExportOpen(true)}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-brand-700"
        >
          <Download size={14} />
          {t('Export')}
        </button>
      </div>

      <ResizeDialog open={resizeOpen} onClose={() => setResizeOpen(false)} />
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
    </header>
  )
}
