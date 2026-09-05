import { useRef } from 'react'
import { t } from '../../i18n'
import type { AnimatableProperty } from '../../model/types'
import { useModeStore } from '../../store/mode'

/** The property panel fields shared by the generic sections and the Path section. */

let propertyEditSequence = 0

export function nextMergeKey(field: string): string {
  propertyEditSequence += 1
  return `property-${field}-${propertyEditSequence}`
}

export interface KeyframeControl {
  active: boolean
  animated: boolean
  disabled?: boolean
  property: AnimatableProperty
  onSet(): void
}

export function KeyframeButton({ active, animated, disabled, property, onSet }: KeyframeControl) {
  // Design mode keeps the animated tint on the field but drops the diamonds.
  const designMode = useModeStore((state) => state.mode === 'design')
  if (designMode) return null
  const stateClass = active ? ' is-on' : animated ? ' is-animated' : ' is-off'
  const propertyLabel = t(`timeline.property.${property}`)
  return (
    <button
      className={`keyframe-toggle${stateClass}`}
      type="button"
      disabled={disabled}
      aria-label={t('props.setKeyframe', { property: propertyLabel })}
      aria-pressed={active}
      title={disabled ? t('props.solidPaintRequired') : t('props.setKeyframeAtTime', { property: propertyLabel })}
      onClick={onSet}
    >
      <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
        <polygon points="5,.5 9.5,5 5,9.5 .5,5" />
      </svg>
    </button>
  )
}

export function NumericProperty({
  label,
  value,
  onChange,
  step = 1,
  min,
  max,
  suffix,
  fieldKey,
  keyframe,
  disabled,
}: {
  label: string
  value: number | ''
  onChange(value: number, mergeKey: string): void
  step?: number
  min?: number
  max?: number
  suffix?: string
  fieldKey: string
  keyframe?: KeyframeControl
  disabled?: boolean
}) {
  const mergeKey = useRef('')
  return (
    <div className={`property-field${keyframe ? ' is-animatable' : ''}${keyframe?.animated ? ' is-animated' : ''}`}>
      <span>{label}</span>
      <span className="property-input-wrap">
        <input
          aria-label={label}
          type="number"
          inputMode="decimal"
          value={value}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          placeholder={value === '' && !disabled ? t('props.mixed') : undefined}
          onFocus={() => { mergeKey.current = nextMergeKey(fieldKey) }}
          onChange={(event) => {
            if (event.target.value === '') return
            const nextValue = Number(event.target.value)
            if (!Number.isFinite(nextValue)) return
            if (!mergeKey.current) mergeKey.current = nextMergeKey(fieldKey)
            onChange(nextValue, mergeKey.current)
          }}
        />
        {suffix && <span className="property-suffix">{suffix}</span>}
      </span>
      {keyframe && <KeyframeButton {...keyframe} />}
    </div>
  )
}
