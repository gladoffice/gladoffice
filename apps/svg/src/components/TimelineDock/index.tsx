import { useDocumentStore } from '../../store/document'
import { usePlaybackStore } from '../../store/playback'

function timeLabel(timeMs: number): string {
  return `${(timeMs / 1000).toFixed(3)}s`
}

export function TimelineDock() {
  const duration = useDocumentStore((state) => state.project.duration)
  const currentTime = usePlaybackStore((state) => state.currentTime)
  const playing = usePlaybackStore((state) => state.playing)
  const loop = usePlaybackStore((state) => state.loop)
  const togglePlayback = () => {
    const state = usePlaybackStore.getState()
    if (state.playing) state.pause()
    else {
      if (state.currentTime >= duration) state.seek(0)
      state.play()
    }
  }

  return (
    <section className="timeline-dock" aria-label="Timeline">
      <header className="panel-header">
        <span>Timeline</span>
        <span className="panel-meta">{timeLabel(currentTime)} / {timeLabel(duration)}</span>
      </header>
      <div className="playback-controls">
        <button
          className="playback-button"
          type="button"
          aria-label={playing ? 'Pause animation' : 'Play animation'}
          onClick={togglePlayback}
        >
          <span aria-hidden="true">{playing ? '❚❚' : '▶'}</span>
          <span>{playing ? 'Pause' : 'Play'}</span>
        </button>
        <label className="loop-control">
          <input
            type="checkbox"
            checked={loop}
            onChange={(event) => usePlaybackStore.getState().setLoop(event.target.checked)}
          />
          <span>Loop</span>
        </label>
        <input
          className="playback-scrubber"
          aria-label="Animation time"
          type="range"
          min={0}
          max={Math.max(0, duration)}
          step={1}
          value={Math.min(Math.max(0, duration), currentTime)}
          onChange={(event) => usePlaybackStore.getState().seek(Number(event.target.value))}
        />
        <output className="playback-time">{timeLabel(currentTime)}</output>
      </div>
    </section>
  )
}
