import type React from 'react'
import { Sparkles } from 'lucide-react'
import { useEditor } from '../../store/editorStore'
import { useT } from '../../i18n'
import { GestureSlider, Popover } from '../ui'
import { ColorPickerPopover } from '../pickers/ColorPickerPopover'
import { designScale } from '../actions'
import type { CanvasElement, ImageElement, Shadow, ShapeElement, TextElement } from '../../types'

/**
 * One home for the looks the document model supports beyond fill and font:
 * drop shadow (text, shapes, images), text outline and highlight, image border.
 */

type Styled = TextElement | ShapeElement | ImageElement

function defaultShadow(): Shadow {
  const k = designScale()
  return { x: 0, y: Math.round(8 * k), blur: Math.round(24 * k), color: '#00000059' }
}

export function EffectsPopover({ els }: { els: Styled[] }) {
  const t = useT()
  const updateElements = useEditor((s) => s.updateElements)
  const ids = els.map((e) => e.id)
  const first = els[0]

  const patch = (fn: (el: CanvasElement) => void, transient = false) =>
    updateElements(ids, fn, transient ? { transient: true } : undefined)

  const shadow = first.shadow
  const text = first.type === 'text' ? first : null
  const image = first.type === 'image' ? first : null
  const active =
    !!shadow ||
    !!(text && (text.strokeWidth || text.backgroundColor)) ||
    !!(image && image.borderWidth)

  return (
    <Popover
      width={272}
      trigger={(open) => (
        <button
          type="button"
          title={t('Effects: shadow, outline, highlight')}
          className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors hover:bg-ink-50 ${
            active ? 'border-brand-300 text-brand-700' : 'border-ink-200 text-ink-700'
          } ${open ? 'ring-2 ring-brand-300' : ''}`}
        >
          <Sparkles size={14} />
          {t('Effects')}
        </button>
      )}
    >
      <div className="flex flex-col divide-y divide-ink-100">
        {/* ── shadow */}
        <Section
          title={t('Shadow')}
          on={!!shadow}
          onToggle={(on) =>
            patch((el) => {
              if (el.type === 'text' || el.type === 'shape' || el.type === 'image')
                el.shadow = on ? defaultShadow() : undefined
            })
          }
        >
          {shadow && (
            <>
              <ColorRow
                label={t('Color')}
                value={shadow.color}
                onChange={(c) =>
                  patch((el) => {
                    const s = (el as Styled).shadow
                    if (s) (el as Styled).shadow = { ...s, color: c }
                  }, true)
                }
              />
              {(
                [
                  ['blur', t('Blur'), 0, 120],
                  ['x', t('Offset X'), -120, 120],
                  ['y', t('Offset Y'), -120, 120],
                ] as const
              ).map(([key, label, min, max]) => (
                <SliderRow
                  key={key}
                  label={label}
                  value={shadow[key]}
                  min={min}
                  max={max}
                  onChange={(v) =>
                    patch((el) => {
                      const s = (el as Styled).shadow
                      if (s) (el as Styled).shadow = { ...s, [key]: v }
                    }, true)
                  }
                />
              ))}
            </>
          )}
        </Section>

        {/* ── text outline */}
        {text && (
          <Section
            title={t('Outline')}
            on={!!text.strokeWidth}
            onToggle={(on) =>
              patch((el) => {
                if (el.type !== 'text') return
                el.strokeWidth = on ? Math.max(1, Math.round(el.fontSize / 24)) : undefined
                el.strokeColor = on ? (el.strokeColor ?? '#1f232d') : el.strokeColor
              })
            }
          >
            {!!text.strokeWidth && (
              <>
                <ColorRow
                  label={t('Color')}
                  value={text.strokeColor ?? '#1f232d'}
                  onChange={(c) =>
                    patch((el) => {
                      if (el.type === 'text') el.strokeColor = c
                    }, true)
                  }
                />
                <SliderRow
                  label={t('Thickness')}
                  value={text.strokeWidth}
                  min={0.5}
                  max={Math.max(12, Math.round(text.fontSize / 6))}
                  step={0.5}
                  onChange={(v) =>
                    patch((el) => {
                      if (el.type === 'text') el.strokeWidth = v
                    }, true)
                  }
                />
              </>
            )}
          </Section>
        )}

        {/* ── text highlight */}
        {text && (
          <Section
            title={t('Highlight')}
            on={!!text.backgroundColor}
            onToggle={(on) =>
              patch((el) => {
                if (el.type === 'text') el.backgroundColor = on ? '#ffde59' : undefined
              })
            }
          >
            {text.backgroundColor && (
              <ColorRow
                label={t('Color')}
                value={text.backgroundColor}
                onChange={(c) =>
                  patch((el) => {
                    if (el.type === 'text') el.backgroundColor = c
                  }, true)
                }
              />
            )}
          </Section>
        )}

        {/* ── image border */}
        {image && (
          <Section
            title={t('Border')}
            on={!!image.borderWidth}
            onToggle={(on) =>
              patch((el) => {
                if (el.type !== 'image') return
                el.borderWidth = on ? Math.max(2, Math.round(6 * designScale())) : undefined
                el.borderColor = on ? (el.borderColor ?? '#ffffff') : el.borderColor
              })
            }
          >
            {!!image.borderWidth && (
              <>
                <ColorRow
                  label={t('Color')}
                  value={image.borderColor ?? '#ffffff'}
                  onChange={(c) =>
                    patch((el) => {
                      if (el.type === 'image') el.borderColor = c
                    }, true)
                  }
                />
                <SliderRow
                  label={t('Thickness')}
                  value={image.borderWidth}
                  min={1}
                  max={80}
                  onChange={(v) =>
                    patch((el) => {
                      if (el.type === 'image') el.borderWidth = v
                    }, true)
                  }
                />
              </>
            )}
          </Section>
        )}
      </div>
    </Popover>
  )
}

function Section({
  title,
  on,
  onToggle,
  children,
}: {
  title: string
  on: boolean
  onToggle: (on: boolean) => void
  children?: React.ReactNode
}) {
  return (
    <div className="p-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-ink-800">{title}</span>
        <Switch on={on} onChange={onToggle} label={title} />
      </div>
      {on && children && <div className="mt-2.5 flex flex-col gap-2">{children}</div>}
    </div>
  )
}

export function Switch({
  on,
  onChange,
  label,
}: {
  on: boolean
  onChange: (on: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? 'bg-brand-600' : 'bg-ink-200'}`}
    >
      <span
        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`}
      />
    </button>
  )
}

function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (c: string) => void
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-ink-500">{label}</span>
      <ColorPickerPopover
        label={label}
        value={value}
        onChange={(fill) => {
          if (typeof fill === 'string') onChange(fill)
        }}
      />
    </div>
  )
}

function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="text-ink-500">{label}</span>
        <span className="tabular-nums text-ink-400">{Math.round(value * 10) / 10}</span>
      </div>
      <GestureSlider value={value} min={min} max={max} step={step} onChange={onChange} />
    </div>
  )
}
