import { useEffect } from 'react'
import { useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { createText } from '../../utils/factory'
import { designScale, insertElements, visibleCenter } from '../actions'
import { ensurePreviewFont } from '../../fonts/loader'

/** Text presets + curated font pairings. */

const DRAG_MIME = 'application/x-artboard'

interface TextPreset {
  id: string
  label: string
  text: string
  fontSize: number
  fontWeight: number
  previewClass: string
}

const TEXT_PRESETS: TextPreset[] = [
  {
    id: 'heading',
    label: 'Add a heading',
    text: 'Add a heading',
    fontSize: 64,
    fontWeight: 700,
    previewClass: 'text-2xl font-bold text-ink-900',
  },
  {
    id: 'subheading',
    label: 'Add a subheading',
    text: 'Add a subheading',
    fontSize: 36,
    fontWeight: 600,
    previewClass: 'text-lg font-semibold text-ink-800',
  },
  {
    id: 'body',
    label: 'Add a little body text',
    text: 'Add a little body text',
    fontSize: 18,
    fontWeight: 400,
    previewClass: 'text-sm text-ink-700',
  },
]

interface FontCombo {
  heading: string
  headingWeight: number
  body: string
}

const FONT_COMBOS: FontCombo[] = [
  { heading: 'Playfair Display', headingWeight: 700, body: 'Inter' },
  { heading: 'Bebas Neue', headingWeight: 400, body: 'Open Sans' },
  { heading: 'Space Grotesk', headingWeight: 700, body: 'Work Sans' },
  { heading: 'Abril Fatface', headingWeight: 400, body: 'Lato' },
  { heading: 'DM Serif Display', headingWeight: 400, body: 'Sora' },
  { heading: 'Caveat', headingWeight: 700, body: 'Montserrat' },
]

export function TextPanel() {
  const t = useT()

  useEffect(() => {
    for (const combo of FONT_COMBOS) {
      ensurePreviewFont(combo.heading)
      ensurePreviewFont(combo.body)
    }
  }, [])

  const presetProps = (preset: TextPreset) => {
    const { doc } = useEditor.getState()
    const fontSize = Math.round(preset.fontSize * designScale())
    const width = Math.round(Math.min(600 * designScale(), doc.width * 0.7))
    const height = Math.round(fontSize * 1.25)
    return {
      text: t(preset.text),
      fontSize,
      fontWeight: preset.fontWeight,
      width,
      height,
      x: Math.round((doc.width - width) / 2),
      y: Math.round(visibleCenter().y - height / 2),
    }
  }

  const addPreset = (preset: TextPreset) => {
    insertElements([createText(presetProps(preset))], { edit: true })
  }

  const addCombo = (combo: FontCombo) => {
    const { doc } = useEditor.getState()
    const k = designScale()
    const width = Math.round(Math.min(600 * k, doc.width * 0.7))
    const x = 0
    const headingSize = Math.round(48 * k)
    const bodySize = Math.round(20 * k)
    const headingH = Math.round(headingSize * 1.15)
    const bodyH = Math.round(bodySize * 1.4)
    const gap = Math.round(14 * k)
    const y0 = 0
    insertElements([
      createText({
        text: t('Add a heading'),
        fontFamily: combo.heading,
        fontSize: headingSize,
        fontWeight: combo.headingWeight,
        lineHeight: 1.15,
        align: 'center',
        width,
        height: headingH,
        x,
        y: y0,
      }),
      createText({
        text: t('Add a supporting line of body text'),
        fontFamily: combo.body,
        fontSize: bodySize,
        fontWeight: 400,
        lineHeight: 1.4,
        align: 'center',
        width,
        height: bodyH,
        x,
        y: y0 + headingH + gap,
      }),
    ])
  }

  return (
    <div className="flex flex-col gap-2 p-3">
      {TEXT_PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          title={t(preset.label)}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(
              DRAG_MIME,
              JSON.stringify({ kind: 'text', props: presetProps(preset) }),
            )
            e.dataTransfer.effectAllowed = 'copy'
          }}
          onClick={() => addPreset(preset)}
          className="rounded-xl border border-ink-200 p-3 text-left transition-colors hover:border-brand-400 hover:bg-brand-50/40"
        >
          <span className={preset.previewClass}>{t(preset.label)}</span>
        </button>
      ))}

      <div className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
        {t('Font combinations')}
      </div>
      <div className="flex flex-col gap-2">
        {FONT_COMBOS.map((combo) => (
          <button
            key={`${combo.heading}-${combo.body}`}
            type="button"
            title={`${combo.heading} + ${combo.body}`}
            onClick={() => addCombo(combo)}
            className="rounded-xl border border-ink-200 p-3 text-left transition-colors hover:border-brand-400 hover:bg-brand-50/40"
          >
            <div
              className="truncate text-lg leading-snug text-ink-900"
              style={{
                fontFamily: `'${combo.heading}', sans-serif`,
                fontWeight: combo.headingWeight,
              }}
            >
              {combo.heading}
            </div>
            <div
              className="mt-0.5 truncate text-xs text-ink-500"
              style={{ fontFamily: `'${combo.body}', sans-serif` }}
            >
              {combo.body}
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}
