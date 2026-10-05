import type React from 'react'
import { useMemo, useState } from 'react'
import { HexAlphaColorPicker, HexColorInput } from 'react-colorful'
import { Popover } from '../ui'
import { useT } from '../../i18n'
import { useEditor } from '../../store/editorStore'
import { documentColors, DEFAULT_SWATCHES, formatColor, parseColor } from '../../utils/color'
import { fillToCss, isGradient } from '../../utils/fills'
import type { Fill, GradientFill } from '../../types'
import { clamp } from '../../utils/geometry'
import { Pipette, Plus, Trash2 } from 'lucide-react'

/**
 * Color (and optional gradient) picker. Continuous drags are folded into a
 * single undo step via the surrounding gesture.
 */
export function ColorPickerPopover({
  value,
  onChange,
  allowGradient = false,
  label = 'Color',
  trigger,
}: {
  value: Fill
  onChange: (fill: Fill) => void
  allowGradient?: boolean
  label?: string
  trigger?: (open: boolean) => React.ReactNode
}) {
  const t = useT()
  return (
    <Popover
      width={252}
      trigger={
        trigger ??
        ((open) => (
          <button
            type="button"
            title={t(label)}
            aria-label={t(label)}
            className={`h-7 w-7 shrink-0 cursor-pointer rounded-lg border border-ink-200 shadow-inner transition-transform hover:scale-105 ${
              open ? 'ring-2 ring-brand-400' : ''
            }`}
            style={{ background: fillToCss(value) }}
          />
        ))
      }
    >
      <PickerBody value={value} onChange={onChange} allowGradient={allowGradient} />
    </Popover>
  )
}

function PickerBody({
  value,
  onChange,
  allowGradient,
}: {
  value: Fill
  onChange: (fill: Fill) => void
  allowGradient: boolean
}) {
  const t = useT()
  const beginGesture = useEditor((s) => s.beginGesture)
  const endGesture = useEditor((s) => s.endGesture)
  const doc = useEditor((s) => s.doc)
  const docColors = useMemo(() => documentColors(doc), [doc])
  const gradient = isGradient(value) ? value : null
  const [tab, setTab] = useState<'solid' | 'gradient'>(gradient ? 'gradient' : 'solid')
  const [stopIndex, setStopIndex] = useState(0)

  const solidColor = gradient ? (gradient.stops[0]?.color ?? '#5b6cf4') : (value as string)

  const switchToGradient = () => {
    setTab('gradient')
    if (!gradient) {
      onChange({
        type: 'linear',
        angle: 135,
        stops: [
          { color: solidColor, offset: 0 },
          { color: shiftColor(solidColor), offset: 1 },
        ],
      })
    }
  }

  const updateGradient = (patch: Partial<GradientFill>) => {
    if (!gradient) return
    onChange({ ...gradient, ...patch })
  }

  const updateStop = (i: number, color: string) => {
    if (!gradient) return
    const stops = gradient.stops.map((s, j) => (j === i ? { ...s, color } : s))
    onChange({ ...gradient, stops })
  }

  return (
    <div
      className="p-3"
      onPointerDownCapture={() => beginGesture()}
      onPointerUpCapture={() => endGesture()}
    >
      {allowGradient && (
        <div className="mb-3 flex rounded-lg bg-ink-100 p-0.5">
          {(['solid', 'gradient'] as const).map((mode) => (
            <button
              key={mode}
              className={`flex-1 rounded-md py-1 text-xs font-semibold capitalize ${
                tab === mode ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500'
              }`}
              onClick={() =>
                mode === 'gradient' ? switchToGradient() : (setTab('solid'), onChange(solidColor))
              }
            >
              {t(mode)}
            </button>
          ))}
        </div>
      )}

      {tab === 'solid' || !gradient ? (
        <>
          <HexAlphaColorPicker
            color={normalizeHex(solidColor)}
            onChange={(c) => onChange(c)}
            style={{ width: '100%', height: 168 }}
          />
          <div className="mt-2 flex items-center gap-2">
            <span className="text-xs font-medium text-ink-400">HEX</span>
            <HexColorInput
              color={normalizeHex(solidColor)}
              onChange={(c) => onChange(c)}
              prefixed
              alpha
              className="w-full rounded-lg border border-ink-200 px-2 py-1 text-xs font-medium uppercase outline-none focus:border-brand-400"
            />
            {'EyeDropper' in window && (
              <button
                type="button"
                title={t('Pick color from screen')}
                className="flex h-7 w-8 shrink-0 items-center justify-center rounded-lg border border-ink-200 text-ink-600 hover:bg-ink-50"
                onClick={async () => {
                  try {
                    const result = await new (window as any).EyeDropper().open()
                    onChange(result.sRGBHex)
                  } catch {
                    /* cancelled */
                  }
                }}
              >
                <Pipette size={13} />
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          {/* gradient preview + stops */}
          <div
            className="h-10 w-full rounded-lg border border-ink-200"
            style={{ background: fillToCss(gradient) }}
          />
          <div className="mt-2 flex items-center gap-1.5">
            {gradient.stops.map((s, i) => (
              <button
                key={i}
                className={`h-6 w-6 rounded-full border-2 ${
                  i === stopIndex ? 'border-brand-500' : 'border-white'
                } shadow`}
                style={{ background: s.color }}
                onClick={() => setStopIndex(i)}
                title={`${t('Stop')} ${i + 1}`}
              />
            ))}
            {gradient.stops.length < 4 && (
              <button
                className="flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-ink-300 text-ink-400 hover:text-ink-700"
                title={t('Add stop')}
                onClick={() => {
                  const stops = [...gradient.stops, { color: solidColor, offset: 0.5 }].sort(
                    (a, b) => a.offset - b.offset,
                  )
                  updateGradient({ stops })
                }}
              >
                <Plus size={12} />
              </button>
            )}
            {gradient.stops.length > 2 && (
              <button
                className="ml-auto flex h-6 w-6 items-center justify-center rounded-lg text-ink-400 hover:text-red-500"
                title={t('Remove stop')}
                onClick={() => {
                  const stops = gradient.stops.filter((_, j) => j !== stopIndex)
                  setStopIndex(0)
                  updateGradient({ stops })
                }}
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>

          <div className="mt-2">
            <HexAlphaColorPicker
              color={normalizeHex(gradient.stops[stopIndex]?.color ?? '#000')}
              onChange={(c) => updateStop(stopIndex, c)}
              style={{ width: '100%', height: 140 }}
            />
          </div>

          <div className="mt-2 flex items-center gap-2 text-xs text-ink-500">
            <span>{t('Position')}</span>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round((gradient.stops[stopIndex]?.offset ?? 0) * 100)}
              className="flex-1 accent-brand-600"
              onChange={(e) => {
                const stops = gradient.stops.map((s, j) =>
                  j === stopIndex
                    ? { ...s, offset: clamp(parseInt(e.target.value) / 100, 0, 1) }
                    : s,
                )
                updateGradient({ stops })
              }}
            />
          </div>

          <div className="mt-1 flex items-center gap-2 text-xs text-ink-500">
            <span>{t('Angle')}</span>
            <input
              type="range"
              min={0}
              max={360}
              value={gradient.angle}
              disabled={gradient.type === 'radial'}
              className="flex-1 accent-brand-600 disabled:opacity-40"
              onChange={(e) => updateGradient({ angle: parseInt(e.target.value) })}
            />
            <button
              className={`rounded-md px-1.5 py-0.5 font-semibold ${
                gradient.type === 'radial'
                  ? 'bg-brand-50 text-brand-600'
                  : 'bg-ink-100 text-ink-500'
              }`}
              onClick={() =>
                updateGradient({ type: gradient.type === 'radial' ? 'linear' : 'radial' })
              }
            >
              {t('Radial')}
            </button>
          </div>
        </>
      )}

      {docColors.length > 0 && (
        <>
          <div className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
            {t('Document colors')}
          </div>
          <SwatchRow colors={docColors} onPick={(c) => onChange(c)} />
        </>
      )}

      <div className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
        {t('Default')}
      </div>
      <SwatchRow colors={DEFAULT_SWATCHES} onPick={(c) => onChange(c)} />
    </div>
  )
}

function SwatchRow({ colors, onPick }: { colors: string[]; onPick: (c: string) => void }) {
  return (
    <div className="grid grid-cols-8 gap-1.5">
      {colors.map((c) => (
        <button
          key={c}
          title={c}
          className="oab-checker h-6 w-6 rounded-md border border-ink-200/70 transition-transform hover:scale-110"
          onClick={() => onPick(c)}
        >
          <span className="block h-full w-full rounded-[5px]" style={{ background: c }} />
        </button>
      ))}
    </div>
  )
}

/** Any stored color (#hex, rgb(), rgba(), transparent) as hex for the picker */
function normalizeHex(c: string): string {
  if (c === 'transparent') return '#ffffff00'
  const parsed = parseColor(c)
  return parsed ? formatColor(parsed) : '#5b6cf4'
}

/** A pleasant second gradient stop derived from the first */
function shiftColor(hex: string): string {
  const m = hex.replace('#', '')
  if (m.length < 6) return '#8c52ff'
  const r = parseInt(m.slice(0, 2), 16)
  const g = parseInt(m.slice(2, 4), 16)
  const b = parseInt(m.slice(4, 6), 16)
  const to = (v: number) => Math.round(v).toString(16).padStart(2, '0')
  return `#${to(clamp(r * 0.55 + 40, 0, 255))}${to(clamp(g * 0.55 + 10, 0, 255))}${to(clamp(b * 0.7 + 70, 0, 255))}`
}
