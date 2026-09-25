import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { Modal, NumberField, Segmented, toast } from '../ui'
import { useT } from '../../i18n'
import { useEditor } from '../../store/editorStore'
import { SIZE_PRESETS } from '../../data/presets'
import { useEditorConfig } from '../config'
import { useUi } from '../uiState'
import { resizedCopy } from '../../utils/resize'

type Mode = 'this' | 'copies'

/**
 * Resize the open design in place, or — the deterministic "magic resize" —
 * create re-laid-out copies for several formats at once. Content is scaled
 * uniformly and re-anchored to page edges; nothing gets stretched.
 */
export function ResizeDialog() {
  const t = useT()
  const open = useUi((s) => s.dialog === 'resize')
  const openDialog = useUi((s) => s.openDialog)
  const onClose = () => openDialog(null)
  const doc = useEditor((s) => s.doc)
  const resizeDoc = useEditor((s) => s.resizeDoc)
  const requestFit = useEditor((s) => s.requestFit)
  const { onCreateDocument } = useEditorConfig()

  const [mode, setMode] = useState<Mode>('this')
  const [w, setW] = useState(doc.width)
  const [h, setH] = useState(doc.height)
  const [scaleContent, setScaleContent] = useState(true)
  const [presetName, setPresetName] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  // re-sync with the document each time the dialog opens
  useEffect(() => {
    if (!open) return
    setW(doc.width)
    setH(doc.height)
    setPresetName(null)
    setScaleContent(true)
    setPicked(new Set())
  }, [open])

  const presets = SIZE_PRESETS.filter((p) => p.category !== 'custom')

  const applyThis = () => {
    resizeDoc(Math.round(w), Math.round(h), scaleContent)
    requestFit()
    toast(t('Resized'))
    onClose()
  }

  const createCopies = async () => {
    if (!onCreateDocument || !picked.size || busy) return
    setBusy(true)
    try {
      const source = useEditor.getState().doc
      const targets = presets.filter((p) => picked.has(p.name))
      for (const p of targets) {
        await onCreateDocument(
          resizedCopy(source, p.width, p.height, `${source.name} — ${t(p.name)}`),
          { open: false },
        )
      }
      toast(
        targets.length === 1
          ? t('1 resized copy created — find it in your designs')
          : `${targets.length} ${t('resized copies created — find them in your designs')}`,
      )
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const toggle = (name: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })

  return (
    <Modal open={open} onClose={onClose} title={t('Resize design')}>
      {onCreateDocument && (
        <div className="mb-3">
          <Segmented<Mode>
            options={[
              { value: 'this', label: t('Resize this design') },
              { value: 'copies', label: t('Create resized copies') },
            ]}
            value={mode}
            onChange={setMode}
          />
        </div>
      )}

      {mode === 'copies' && (
        <p className="mb-3 text-xs leading-relaxed text-ink-500">
          {t(
            'Pick one or more formats. Each gets its own copy, re-laid-out to fit — this design stays as it is.',
          )}
        </p>
      )}

      <div className="oab-scroll grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1">
        {presets.map((p) => {
          const selected = mode === 'this' ? presetName === p.name : picked.has(p.name)
          return (
            <button
              key={p.name}
              type="button"
              title={`${t(p.name)} — ${p.width} × ${p.height}px`}
              onClick={() => {
                if (mode === 'copies') return toggle(p.name)
                setW(p.width)
                setH(p.height)
                setPresetName(p.name)
              }}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                selected
                  ? 'border-brand-500 bg-brand-50/50 ring-1 ring-brand-500'
                  : 'border-ink-100 hover:border-ink-300'
              }`}
            >
              <SizeGlyph width={p.width} height={p.height} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-ink-900">{t(p.name)}</span>
                <span className="block text-[11px] text-ink-400">
                  {p.width} × {p.height}px
                </span>
              </span>
              {mode === 'copies' && selected && (
                <Check size={14} className="shrink-0 text-brand-600" />
              )}
            </button>
          )
        })}
      </div>

      {mode === 'this' ? (
        <>
          <div className="mt-4 flex items-center gap-2">
            <NumberField
              label={t('W')}
              value={w}
              min={50}
              max={8000}
              suffix="px"
              onCommit={(v) => {
                setW(v)
                setPresetName(null)
              }}
            />
            <NumberField
              label={t('H')}
              value={h}
              min={50}
              max={8000}
              suffix="px"
              onCommit={(v) => {
                setH(v)
                setPresetName(null)
              }}
            />
          </div>

          <label className="mt-3 flex cursor-pointer select-none items-center gap-2">
            <input
              type="checkbox"
              className="sr-only"
              checked={scaleContent}
              onChange={(e) => setScaleContent(e.target.checked)}
            />
            <span
              aria-hidden
              className={`flex h-[18px] w-[18px] items-center justify-center rounded-md border transition-colors ${
                scaleContent
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-ink-300 bg-white text-transparent'
              }`}
            >
              <Check size={12} strokeWidth={3} />
            </span>
            <span className="text-xs text-ink-700">
              {t('Re-lay-out elements to fit (no stretching)')}
            </span>
          </label>

          <button
            type="button"
            onClick={applyThis}
            className="mt-4 w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
          >
            {t('Resize')}
          </button>
        </>
      ) : (
        <button
          type="button"
          disabled={!picked.size || busy}
          onClick={() => void createCopies()}
          className="mt-4 w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-700 disabled:cursor-default disabled:opacity-50"
        >
          {picked.size ? `${t('Create copies')} (${picked.size})` : t('Pick at least one format')}
        </button>
      )}
    </Modal>
  )
}

/** Tiny proportional rectangle so formats are recognisable at a glance */
function SizeGlyph({ width, height }: { width: number; height: number }) {
  const max = 18
  const k = max / Math.max(width, height)
  return (
    <span className="flex h-5 w-5 shrink-0 items-center justify-center">
      <span
        className="rounded-[2px] border border-ink-300 bg-ink-50"
        style={{ width: Math.max(4, width * k), height: Math.max(3, height * k) }}
      />
    </span>
  )
}
