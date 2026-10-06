<script lang="ts">
  import { t } from '../../i18n'
  import { useDocumentStore } from '../../store/document'
  import { usePlaybackStore } from '../../store/playback'
  import { SetProjectTimingCommand } from '../../store/project-commands'
  import { documentState, playbackState, timelineState } from '../../store/reactive.svelte'
  import { useTimelineStore } from '../../store/timeline'
  import Icon from '../Icon.svelte'
  import { formatTimecode } from './helpers'
  import TimingField from './TimingField.svelte'

  const fps = $derived(documentState.current.project.fps)
  const duration = $derived(documentState.current.project.duration)
  const currentTime = $derived(playbackState.current.currentTime)
  const playing = $derived(playbackState.current.playing)
  const loop = $derived(playbackState.current.loop)
  const autoKey = $derived(timelineState.current.autoKey)

  function togglePlayback() {
    const playback = usePlaybackStore.getState()
    if (playback.playing) playback.pause()
    else {
      if (playback.currentTime >= duration) playback.seek(0)
      playback.play()
    }
  }
</script>

<div class="timeline-transport" aria-label={t('timeline.playbackControls')}>
  <div class="transport-buttons">
    <button
      type="button"
      aria-label={t('timeline.goToStart')}
      title={t('timeline.goToStartShortcut')}
      onclick={() => usePlaybackStore.getState().seek(0)}
    ><Icon name="start" /></button>
    <button
      class="transport-play"
      type="button"
      aria-label={t(playing ? 'timeline.pauseAnimation' : 'timeline.playAnimation')}
      title={t(playing ? 'timeline.pauseShortcut' : 'timeline.playShortcut')}
      onclick={togglePlayback}
    ><Icon name={playing ? 'pause' : 'play'} /></button>
    <button
      class={loop ? 'is-active' : ''}
      type="button"
      aria-label={t('timeline.loopPlayback')}
      aria-pressed={loop}
      title={t('timeline.loopPlayback')}
      onclick={() => usePlaybackStore.getState().setLoop(!loop)}
    ><Icon name="loop" /></button>
    <button
      class={['auto-key-button', autoKey && 'is-recording']}
      type="button"
      aria-label={t('timeline.autoKey')}
      aria-pressed={autoKey}
      title={t('timeline.autoKeyHint')}
      onclick={() => useTimelineStore.getState().setAutoKey(!autoKey)}
    ><Icon name="record" /></button>
  </div>

  <div class="timeline-transport-right">
    <output class="timeline-timecode" aria-label={t('timeline.currentTimeDuration')}>
      <span>{formatTimecode(currentTime, fps)}</span>
      <span class="timeline-time-total">/ {formatTimecode(duration, fps)}</span>
    </output>

    <div class="timeline-settings">
      <TimingField
        label={t('timeline.duration')}
        value={Number((duration / 1000).toFixed(3))}
        min={0.001}
        step={0.1}
        suffix={t('timeline.secondsShort')}
        onCommit={(seconds) => useDocumentStore.getState().execute(SetProjectTimingCommand({ duration: seconds * 1000 }))}
      />
      <TimingField
        label={t('timeline.frameRate')}
        value={fps}
        min={1}
        step={1}
        suffix={t('timeline.fpsShort')}
        onCommit={(nextFps) => useDocumentStore.getState().execute(SetProjectTimingCommand({ fps: nextFps }))}
      />
      <span class="timeline-snap-status" role="img" aria-label={t('timeline.snapOn')} title={t('timeline.snapHint')}><Icon name="snap" /></span>
    </div>
  </div>
</div>
