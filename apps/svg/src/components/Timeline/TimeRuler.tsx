import { useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { t } from '../../i18n'
import { usePlaybackStore } from '../../store/playback'
import { getTimelineTickSpacing } from './helpers'

interface TimeRulerProps {
  duration: number
  pixelsPerSecond: number
  scrollLeft: number
  viewportWidth: number
  originOffset: number
}

function tickLabel(timeMs: number): string {
  const totalSeconds = timeMs / 1000
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds - minutes * 60
  const value = Number.isInteger(seconds) ? String(seconds) : String(Number(seconds.toFixed(2)))
  return `${minutes}:${value.padStart(2, '0')}`
}

export function TimeRuler({ duration, pixelsPerSecond, scrollLeft, viewportWidth, originOffset }: TimeRulerProps) {
  const pointerId = useRef<number | null>(null)
  const { minorMs, majorMs } = getTimelineTickSpacing(pixelsPerSecond)
  const visibleStart = Math.max(0, ((scrollLeft - originOffset) / pixelsPerSecond) * 1000 - minorMs * 2)
  const visibleEnd = Math.min(
    duration,
    ((scrollLeft + viewportWidth - originOffset) / pixelsPerSecond) * 1000 + minorMs * 2,
  )
  const firstTick = Math.max(0, Math.floor(visibleStart / minorMs) * minorMs)
  const ticks: Array<{ time: number; major: boolean }> = []
  for (let time = firstTick; time <= visibleEnd + 0.001; time += minorMs) {
    const major = Math.abs(time / majorMs - Math.round(time / majorMs)) < 1e-6
    ticks.push({ time, major })
  }

  const scrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    const time = ((event.clientX - bounds.left - originOffset) / pixelsPerSecond) * 1000
    usePlaybackStore.getState().seek(Math.min(duration, Math.max(0, time)))
  }

  return (
    <div
      className="timeline-ruler"
      aria-label={t('timeline.timeRuler')}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        pointerId.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
        scrub(event)
      }}
      onPointerMove={(event) => {
        if (pointerId.current === event.pointerId) scrub(event)
      }}
      onPointerUp={(event) => {
        if (pointerId.current !== event.pointerId) return
        scrub(event)
        pointerId.current = null
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId)
        }
      }}
      onPointerCancel={() => { pointerId.current = null }}
    >
      {ticks.map((tick) => (
        <span
          className={`timeline-ruler-tick${tick.major ? ' is-major' : ''}`}
          key={tick.time}
          style={{ left: originOffset + tick.time * pixelsPerSecond / 1000 }}
        >
          {tick.major && <span>{tickLabel(tick.time)}</span>}
        </span>
      ))}
      <span
        className="timeline-duration-mark"
        style={{ left: originOffset + duration * pixelsPerSecond / 1000 }}
        aria-hidden="true"
      />
    </div>
  )
}
