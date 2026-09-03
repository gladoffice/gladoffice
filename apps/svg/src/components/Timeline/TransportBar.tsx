import { useEffect, useState } from 'react'
import { t } from '../../i18n'
import { useDocumentStore } from '../../store/document'
import { usePlaybackStore } from '../../store/playback'
import { SetProjectTimingCommand } from '../../store/project-commands'
import { useTimelineStore } from '../../store/timeline'
import { Icon } from '../Icons'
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
    <div className="timeline-transport" aria-label={t('timeline.playbackControls')}>
      <div className="transport-buttons">
        <button
          type="button"
          aria-label={t('timeline.goToStart')}
          title={t('timeline.goToStartShortcut')}
          onClick={() => usePlaybackStore.getState().seek(0)}
        >
          <Icon name="start" />
        </button>
        <button
          className="transport-play"
          type="button"
          aria-label={t(playing ? 'timeline.pauseAnimation' : 'timeline.playAnimation')}
          title={t(playing ? 'timeline.pauseShortcut' : 'timeline.playShortcut')}
          onClick={togglePlayback}
        >
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <button
          className={loop ? 'is-active' : ''}
          type="button"
          aria-label={t('timeline.loopPlayback')}
          aria-pressed={loop}
          title={t('timeline.loopPlayback')}
          onClick={() => usePlaybackStore.getState().setLoop(!loop)}
        >
          <Icon name="loop" />
        </button>
        <button
          className={`auto-key-button${autoKey ? ' is-recording' : ''}`}
          type="button"
          aria-label={t('timeline.autoKey')}
          aria-pressed={autoKey}
          title={t('timeline.autoKeyHint')}
          onClick={() => useTimelineStore.getState().setAutoKey(!autoKey)}
        >
          <Icon name="record" />
        </button>
      </div>

      <div className="timeline-transport-right">
        <output className="timeline-timecode" aria-label={t('timeline.currentTimeDuration')}>
          <span>{formatTimecode(currentTime, fps)}</span>
          <span className="timeline-time-total">/ {formatTimecode(duration, fps)}</span>
        </output>

        <div className="timeline-settings">
          <TimingField
            label={t('timeline.duration')}
            value={Number((duration / 1000).toFixed(3))}
            min={0.001}
            step={0.1}
            suffix={t('timeline.secondsShort')}
            onCommit={(seconds) => useDocumentStore.getState().execute(
              SetProjectTimingCommand({ duration: seconds * 1000 }),
            )}
          />
          <TimingField
            label={t('timeline.frameRate')}
            value={fps}
            min={1}
            step={1}
            suffix={t('timeline.fpsShort')}
            onCommit={(nextFps) => useDocumentStore.getState().execute(
              SetProjectTimingCommand({ fps: nextFps }),
            )}
          />
          <span
            className="timeline-snap-status"
            role="img"
            aria-label={t('timeline.snapOn')}
            title={t('timeline.snapHint')}
          >
            <Icon name="snap" />
          </span>
        </div>
      </div>
    </div>
  )
}
