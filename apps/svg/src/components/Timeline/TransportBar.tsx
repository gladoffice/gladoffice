import { useEffect, useState } from 'react'
import { useDocumentStore } from '../../store/document'
import { usePlaybackStore } from '../../store/playback'
import { SetProjectTimingCommand } from '../../store/project-commands'
import { useTimelineStore } from '../../store/timeline'
import { formatTimecode } from './helpers'

function TimingField({
  label,
  value,
  step,
  min,
  suffix,
  onCommit,
}: {
  label: string
  value: number
  step: number
  min: number
  suffix: string
  onCommit(value: number): void
}) {
  const [draft, setDraft] = useState(String(value))

  useEffect(() => setDraft(String(value)), [value])

  const commit = () => {
    const next = Number(draft)
    if (Number.isFinite(next) && next >= min) onCommit(next)
    else setDraft(String(value))
  }

  return (
    <label className="timeline-setting">
      <span>{label}</span>
      <span className="timeline-setting-input">
        <input
          type="number"
          value={draft}
          min={min}
          step={step}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') {
              setDraft(String(value))
              event.currentTarget.blur()
            }
          }}
        />
        <span>{suffix}</span>
      </span>
    </label>
  )
}

export function TransportBar() {
  const fps = useDocumentStore((state) => state.project.fps)
  const duration = useDocumentStore((state) => state.project.duration)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const playing = usePlaybackStore((state) => state.playing)
  const loop = usePlaybackStore((state) => state.loop)
  const autoKey = useTimelineStore((state) => state.autoKey)

  const togglePlayback = () => {
    const playback = usePlaybackStore.getState()
    if (playback.playing) playback.pause()
    else {
      if (playback.currentTime >= duration) playback.seek(0)
      playback.play()
    }
  }

  return (
    <div className="timeline-transport" aria-label="Playback controls">
      <div className="transport-buttons">
        <button
          type="button"
          aria-label="Go to start"
          title="Go to start (Home)"
          onClick={() => usePlaybackStore.getState().seek(0)}
        >
          <span aria-hidden="true">|◀</span>
        </button>
        <button
          className="transport-play"
          type="button"
          aria-label={playing ? 'Pause animation' : 'Play animation'}
          title={playing ? 'Pause (Space)' : 'Play (Space)'}
          onClick={togglePlayback}
        >
          <span aria-hidden="true">{playing ? 'Ⅱ' : '▶'}</span>
        </button>
        <button
          className={loop ? 'is-active' : ''}
          type="button"
          aria-label="Loop playback"
          aria-pressed={loop}
          title="Loop playback"
          onClick={() => usePlaybackStore.getState().setLoop(!loop)}
        >
          <span aria-hidden="true">↻</span>
        </button>
        <button
          className={`auto-key-button${autoKey ? ' is-recording' : ''}`}
          type="button"
          aria-label="Auto-key"
          aria-pressed={autoKey}
          title="Auto-key animated property changes"
          onClick={() => useTimelineStore.getState().setAutoKey(!autoKey)}
        >
          <span className="record-dot" aria-hidden="true" />
          <span>Auto</span>
        </button>
      </div>

      <output className="timeline-timecode" aria-label="Current time">
        {formatTimecode(currentTime, fps)}
      </output>

      <div className="timeline-settings">
        <TimingField
          label="Duration"
          value={Number((duration / 1000).toFixed(3))}
          min={0.001}
          step={0.1}
          suffix="s"
          onCommit={(seconds) => useDocumentStore.getState().execute(
            SetProjectTimingCommand({ duration: seconds * 1000 }),
          )}
        />
        <TimingField
          label="Frame rate"
          value={fps}
          min={1}
          step={1}
          suffix="fps"
          onCommit={(nextFps) => useDocumentStore.getState().execute(
            SetProjectTimingCommand({ fps: nextFps }),
          )}
        />
      </div>
    </div>
  )
}
