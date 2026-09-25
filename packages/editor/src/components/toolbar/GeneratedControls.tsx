import { useEffect, useState } from 'react'
import { QrCode } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { GestureSlider, Popover } from '../ui'
import { ColorPickerPopover } from '../pickers/ColorPickerPopover'
import { refreshGenerated } from '../../utils/generated'
import type { GeneratedImage, ImageElement } from '../../types'

/** Toolbar for editor-drawn pictures: recolor icons, re-encode QR codes. */
export function GeneratedControls({ el }: { el: ImageElement }) {
  const t = useT()
  const updateElements = useEditor((s) => s.updateElements)
  const g = el.generated!

  const edit = (patch: Partial<GeneratedImage>, transient = false) =>
    updateElements(
      [el.id],
      (draft) => {
        if (draft.type !== 'image' || !draft.generated) return
        draft.generated = { ...draft.generated, ...patch } as GeneratedImage
        refreshGenerated(draft)
      },
      transient ? { transient: true } : undefined,
    )

  if (g.kind === 'icon') {
    return (
      <>
        <ColorPickerPopover
          label="Icon color"
          value={g.color}
          onChange={(fill) => {
            if (typeof fill === 'string') edit({ color: fill }, true)
          }}
        />
        <Popover
          width={220}
          trigger={(open) => (
            <button
              type="button"
              title={t('Line weight')}
              className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 ${open ? 'ring-2 ring-brand-300' : ''}`}
            >
              {t('Line weight')} {g.strokeWidth}
            </button>
          )}
        >
          <div className="p-3">
            <GestureSlider
              value={g.strokeWidth}
              min={0.5}
              max={4}
              step={0.25}
              onChange={(v) => edit({ strokeWidth: v }, true)}
            />
          </div>
        </Popover>
      </>
    )
  }

  return (
    <>
      <QrText value={g.text} onCommit={(text) => edit({ text })} />
      <ColorPickerPopover
        label="QR color"
        value={g.color}
        onChange={(fill) => {
          if (typeof fill === 'string') edit({ color: fill }, true)
        }}
      />
      <ColorPickerPopover
        label="QR background"
        value={g.background}
        onChange={(fill) => {
          if (typeof fill === 'string') edit({ background: fill }, true)
        }}
      />
    </>
  )
}

function QrText({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const t = useT()
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => {
    const next = draft.trim()
    if (next && next !== value) onCommit(next)
    else setDraft(value)
  }
  return (
    <label className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-ink-200 px-2 text-xs focus-within:border-brand-400">
      <QrCode size={14} className="shrink-0 text-ink-400" />
      <input
        value={draft}
        aria-label={t('QR code link or text')}
        placeholder={t('QR code link or text')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setDraft(value)
            ;(e.target as HTMLInputElement).blur()
          }
        }}
        className="w-48 bg-transparent text-ink-800 outline-none"
      />
    </label>
  )
}
