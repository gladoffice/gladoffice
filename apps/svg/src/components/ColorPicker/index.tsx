import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { t } from '../../i18n'
import type { GradientStop, Paint } from '../../model/types'

interface RGBA { r: number; g: number; b: number; a: number }
interface HSV { h: number; s: number; v: number }

export interface ColorPickerProps {
  paint: Paint
  label: string
  animated?: boolean
  onChange(paint: Paint, mergeKey: string): void
}

const SWATCHES = ['#4f8cff', '#7c5cff', '#f25585', '#ff9f43', '#ffd166', '#45c486', '#24b8c7', '#f2f4f8', '#697386', '#171a21']
let colorEditSequence = 0

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value))
}

function byte(value: number): string {
  return Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0')
}

function parseColor(color: string): RGBA {
  const hex = color.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i)
  if (hex) {
    const value = hex[1].length === 3
      ? hex[1].split('').map((part) => part + part).join('')
      : hex[1]
    return {
      r: Number.parseInt(value.slice(0, 2), 16),
      g: Number.parseInt(value.slice(2, 4), 16),
      b: Number.parseInt(value.slice(4, 6), 16),
      a: 1,
    }
  }
  const rgb = color.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i)
  if (rgb) {
    return {
      r: clamp(Number(rgb[1]), 0, 255),
      g: clamp(Number(rgb[2]), 0, 255),
      b: clamp(Number(rgb[3]), 0, 255),
      a: clamp(rgb[4] === undefined ? 1 : Number(rgb[4])),
    }
  }
  return { r: 79, g: 140, b: 255, a: 1 }
}

function rgbaString(color: RGBA): string {
  const hex = `#${byte(color.r)}${byte(color.g)}${byte(color.b)}`
  return color.a >= 0.999 ? hex : `rgba(${Math.round(color.r)},${Math.round(color.g)},${Math.round(color.b)},${Number(color.a.toFixed(3))})`
}

function rgbToHsv(color: RGBA): HSV {
  const r = color.r / 255
  const g = color.g / 255
  const b = color.b / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  let h = 0
  if (delta !== 0) {
    if (max === r) h = 60 * (((g - b) / delta) % 6)
    else if (max === g) h = 60 * ((b - r) / delta + 2)
    else h = 60 * ((r - g) / delta + 4)
  }
  return { h: h < 0 ? h + 360 : h, s: max === 0 ? 0 : delta / max, v: max }
}

function hsvToRgb(hsv: HSV, alpha: number): RGBA {
  const chroma = hsv.v * hsv.s
  const section = hsv.h / 60
  const x = chroma * (1 - Math.abs((section % 2) - 1))
  const m = hsv.v - chroma
  let rgb: [number, number, number]
  if (section < 1) rgb = [chroma, x, 0]
  else if (section < 2) rgb = [x, chroma, 0]
  else if (section < 3) rgb = [0, chroma, x]
  else if (section < 4) rgb = [0, x, chroma]
  else if (section < 5) rgb = [x, 0, chroma]
  else rgb = [chroma, 0, x]
  return { r: (rgb[0] + m) * 255, g: (rgb[1] + m) * 255, b: (rgb[2] + m) * 255, a: alpha }
}

function paintPreview(paint: Paint): string {
  if (paint.kind === 'none') return 'transparent'
  if (paint.kind === 'solid') return paint.color
  const dx = paint.to.x - paint.from.x
  const dy = paint.to.y - paint.from.y
  const angle = Math.atan2(dy, dx) * 180 / Math.PI + 90
  const stops = [...paint.stops]
    .sort((a, b) => a.offset - b.offset)
    .map((stop) => `${rgbaString({ ...parseColor(stop.color), a: stop.opacity })} ${stop.offset * 100}%`)
    .join(', ')
  return `linear-gradient(${angle}deg, ${stops})`
}

function defaultGradient(color: string): Paint {
  return {
    kind: 'linear-gradient',
    from: { x: 0, y: 0 },
    to: { x: 100, y: 0 },
    stops: [
      { offset: 0, color, opacity: 1 },
      { offset: 1, color: '#a9d0ff', opacity: 1 },
    ],
  }
}

function ColorControls({
  color,
  alpha,
  onChange,
  beginEdit,
}: {
  color: string
  alpha: number
  onChange(color: string, alpha: number): void
  beginEdit(): void
}) {
  const rgba = parseColor(color)
  const hsv = rgbToHsv(rgba)
  const areaRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const [hexValue, setHexValue] = useState(`#${byte(rgba.r)}${byte(rgba.g)}${byte(rgba.b)}`)
  const pureHue = rgbaString(hsvToRgb({ h: hsv.h, s: 1, v: 1 }, 1))

  useEffect(() => {
    setHexValue(`#${byte(rgba.r)}${byte(rgba.g)}${byte(rgba.b)}`)
  }, [rgba.b, rgba.g, rgba.r])

  const updateArea = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = areaRef.current?.getBoundingClientRect()
    if (!bounds) return
    const next = {
      h: hsv.h,
      s: clamp((event.clientX - bounds.left) / bounds.width),
      v: clamp(1 - (event.clientY - bounds.top) / bounds.height),
    }
    onChange(rgbaString({ ...hsvToRgb(next, 1), a: 1 }), alpha)
  }

  return (
    <>
      <div
        className="color-hsv-area"
        ref={areaRef}
        style={{ backgroundColor: pureHue }}
        onPointerDown={(event) => {
          beginEdit()
          setDragging(true)
          event.currentTarget.setPointerCapture(event.pointerId)
          updateArea(event)
        }}
        onPointerMove={(event) => { if (dragging) updateArea(event) }}
        onPointerUp={(event) => {
          setDragging(false)
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
        }}
      >
        <span className="color-hsv-thumb" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>
      <label className="color-slider-row">
        <span>{t('color.hue')}</span>
        <input
          className="hue-slider"
          type="range"
          min="0"
          max="359"
          value={Math.round(hsv.h)}
          onPointerDown={beginEdit}
          onChange={(event) => onChange(rgbaString({ ...hsvToRgb({ ...hsv, h: Number(event.target.value) }, 1), a: 1 }), alpha)}
        />
      </label>
      <label className="color-slider-row">
        <span>{t('color.alpha')}</span>
        <input
          className="alpha-slider"
          style={{ '--alpha-color': rgbaString({ ...rgba, a: 1 }) } as React.CSSProperties}
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={alpha}
          onPointerDown={beginEdit}
          onChange={(event) => onChange(rgbaString({ ...rgba, a: 1 }), Number(event.target.value))}
        />
      </label>
      <label className="color-hex-row">
        <span>{t('color.hex')}</span>
        <input
          value={hexValue}
          maxLength={7}
          spellCheck={false}
          onFocus={beginEdit}
          onChange={(event) => {
            setHexValue(event.target.value)
            if (/^#[\da-f]{6}$/i.test(event.target.value)) onChange(event.target.value.toLowerCase(), alpha)
          }}
        />
        <output>{Math.round(alpha * 100)}%</output>
      </label>
      <div className="color-swatches" aria-label={t('color.swatches')}>
        {SWATCHES.map((swatch) => (
          <button
            type="button"
            key={swatch}
            aria-label={t('color.setColor', { color: swatch })}
            style={{ background: swatch }}
            onClick={() => { beginEdit(); onChange(swatch, alpha) }}
          />
        ))}
      </div>
    </>
  )
}

export function ColorPicker({ paint, label, animated = false, onChange }: ColorPickerProps) {
  const [open, setOpen] = useState(false)
  const [selectedStop, setSelectedStop] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const mergeKey = useRef('')
  const beginEdit = () => {
    colorEditSequence += 1
    mergeKey.current = `paint-${label}-${colorEditSequence}`
  }
  const emit = (next: Paint) => {
    if (!mergeKey.current) beginEdit()
    onChange(next, mergeKey.current)
  }

  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])

  const gradient = paint.kind === 'linear-gradient' ? paint : null
  const stopIndex = gradient ? Math.min(selectedStop, gradient.stops.length - 1) : 0
  const activeColor = paint.kind === 'solid'
    ? parseColor(paint.color)
    : gradient ? { ...parseColor(gradient.stops[stopIndex].color), a: gradient.stops[stopIndex].opacity } : parseColor('#4f8cff')
  const colorString = rgbaString({ ...activeColor, a: 1 })
  const gradientStops = useMemo(() => gradient?.stops ?? [], [gradient])
  const paintLabel = paint.kind === 'none'
    ? t('color.none')
    : paint.kind === 'solid'
      ? paint.color.replace(/^#/, '').toUpperCase()
      : t('color.linearGradient')

  const updateActiveColor = (color: string, alpha: number) => {
    if (paint.kind === 'solid') {
      emit({ kind: 'solid', color: rgbaString({ ...parseColor(color), a: alpha }) })
    } else if (gradient) {
      emit({
        ...gradient,
        stops: gradient.stops.map((stop, index) => index === stopIndex ? { ...stop, color, opacity: alpha } : stop),
      })
    }
  }

  return (
    <div className="color-picker" ref={rootRef}>
      <button
        className={`paint-trigger${animated ? ' is-animated' : ''}`}
        type="button"
        aria-label={t('color.edit', { target: label })}
        aria-expanded={open}
        title={t('color.edit', { target: label })}
        onClick={() => setOpen((value) => !value)}
      >
        <span className={`paint-chip${paint.kind === 'none' ? ' is-none' : ''}`} style={{ background: paintPreview(paint) }} />
        <code className="paint-value">{paintLabel}</code>
        {paint.kind !== 'none' && <span className="paint-opacity">{Math.round(activeColor.a * 100)}%</span>}
      </button>
      {open && (
        <div className="color-popover">
          <div className="paint-kind-tabs" role="group" aria-label={t('color.paintType', { target: label })}>
            {(['none', 'solid', 'linear-gradient'] as const).map((kind) => (
              <button
                type="button"
                className={paint.kind === kind ? 'is-active' : ''}
                key={kind}
                onClick={() => {
                  beginEdit()
                  if (kind === 'none') emit({ kind: 'none' })
                  if (kind === 'solid') emit({ kind: 'solid', color: colorString })
                  if (kind === 'linear-gradient') emit(defaultGradient(colorString))
                }}
              >
                {t(kind === 'linear-gradient' ? 'color.gradient' : `color.${kind}`)}
              </button>
            ))}
          </div>

          {gradient && (
            <div className="gradient-editor">
              <div className="gradient-ramp" style={{ background: paintPreview(gradient) }}>
                {gradientStops.map((stop, index) => (
                  <button
                    type="button"
                    className={index === stopIndex ? 'is-active' : ''}
                    key={index}
                    aria-label={t('color.selectStop', { number: index + 1 })}
                    style={{ left: `${stop.offset * 100}%`, background: stop.color }}
                    onClick={() => setSelectedStop(index)}
                  />
                ))}
              </div>
              <div className="gradient-stop-controls">
                <label>
                  <span>{t('color.stop')}</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={Math.round(gradient.stops[stopIndex].offset * 100)}
                    onFocus={beginEdit}
                    onChange={(event) => emit({
                      ...gradient,
                      stops: gradient.stops.map((stop, index) => index === stopIndex
                        ? { ...stop, offset: clamp(Number(event.target.value) / 100) }
                        : stop),
                    })}
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    beginEdit()
                    const stop: GradientStop = { offset: 0.5, color: colorString, opacity: 1 }
                    emit({ ...gradient, stops: [...gradient.stops, stop].sort((a, b) => a.offset - b.offset) })
                    setSelectedStop(gradient.stops.filter((item) => item.offset <= 0.5).length)
                  }}
                >
                  {t('color.addStop')}
                </button>
                <button
                  className="is-danger"
                  type="button"
                  disabled={gradient.stops.length <= 2}
                  onClick={() => {
                    beginEdit()
                    emit({ ...gradient, stops: gradient.stops.filter((_, index) => index !== stopIndex) })
                    setSelectedStop(Math.max(0, stopIndex - 1))
                  }}
                >
                  {t('color.remove')}
                </button>
              </div>
              <div className="gradient-vector-grid">
                {(['from', 'to'] as const).flatMap((point) => (['x', 'y'] as const).map((axis) => (
                  <label key={`${point}-${axis}`}>
                    <span>{t('color.pointAxis', { point: t(point === 'from' ? 'color.from' : 'color.to'), axis: axis.toUpperCase() })}</span>
                    <input
                      type="number"
                      value={gradient[point][axis]}
                      onFocus={beginEdit}
                      onChange={(event) => emit({
                        ...gradient,
                        [point]: { ...gradient[point], [axis]: Number(event.target.value) || 0 },
                      })}
                    />
                  </label>
                )))}
              </div>
            </div>
          )}

          {paint.kind !== 'none' && (
            <ColorControls
              color={colorString}
              alpha={activeColor.a}
              beginEdit={beginEdit}
              onChange={updateActiveColor}
            />
          )}
        </div>
      )}
    </div>
  )
}
