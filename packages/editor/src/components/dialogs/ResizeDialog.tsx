import { useEffect, useState } from 'react'
import { Check } from 'lucide-react'
import { Modal, NumberField, toast } from '../ui'
import { useT } from '../../i18n'
import { useEditor } from '../../store/editorStore'
import { SIZE_PRESETS } from '../../data/presets'

export function ResizeDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const doc = useEditor((s) => s.doc)
  const resizeDoc = useEditor((s) => s.resizeDoc)
  const requestFit = useEditor((s) => s.requestFit)

  const [w, setW] = useState(doc.width)
  const [h, setH] = useState(doc.height)
  const [scaleContent, setScaleContent] = useState(true)
  const [presetName, setPresetName] = useState<string | null>(null)

  // re-sync with the document each time the dialog opens
  useEffect(() => {
    if (!open) return
    setW(doc.width)
    setH(doc.height)
    setPresetName(null)
    setScaleContent(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const apply = () => {
    resizeDoc(Math.round(w), Math.round(h), scaleContent)
    requestFit()
    toast(t('Resized'))
    onClose()
  }

  return (
    <Modal open={open} onClose={onClose} title={t('Resize design')}>
      <div className="oab-scroll grid max-h-56 grid-cols-2 gap-2 overflow-y-auto pr-1">
        {SIZE_PRESETS.map((p) => {
          const selected = presetName === p.name
          return (
            <button
              key={p.name}
              type="button"
              title={`${t(p.name)} — ${p.width} × ${p.height}px`}
              onClick={() => {
                setW(p.width)
                setH(p.height)
                setPresetName(p.name)
              }}
              className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                selected
                  ? 'border-brand-500 bg-brand-50/50 ring-1 ring-brand-500'
                  : 'border-ink-100 hover:border-ink-300'
              }`}
            >
              <div className="truncate text-xs font-medium text-ink-900">{t(p.name)}</div>
              <div className="text-[11px] text-ink-400">
                {p.width} × {p.height}px
              </div>
            </button>
          )
        })}
      </div>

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
        <span className="text-xs text-ink-700">{t('Scale elements to fit')}</span>
      </label>

      <button
        type="button"
        onClick={apply}
        className="mt-4 w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
      >
        {t('Resize')}
      </button>
    </Modal>
  )
}
