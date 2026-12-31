<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import { SetProjectTimingCommand } from '../../store/project-commands'
  import Icon from '../Icon.svelte'
  import { formatTimecode } from './helpers'
  import TimingField from './TimingField.svelte'
  import '../../i18n/en-late'
  const editor = getEditor()
  const { t } = editor

  const fps = $derived(editor.document.project.fps)
  const duration = $derived(editor.document.project.duration)
  const currentTime = $derived(editor.playback.currentTime)
  const playing = $derived(editor.playback.playing)
  const loop = $derived(editor.playback.loop)
  // the document's Loop (saved in the file), not the preview's Loop playback above
  const projectLoop = $derived(editor.document.project.loop !== false)
  const autoKey = $derived(editor.timeline.autoKey)

  function togglePlayback() {
    const playback = editor.playback
    if (playback.playing) playback.pause()
    else {
      if (playback.currentTime >= duration) playback.seek(0)
      playback.play()
    }
  }
</script>

<div class="timeline-transport" role="toolbar" aria-label={t('timeline.playbackControls')}>
  <div class="transport-buttons">
    <button
      type="button"
      aria-label={t('timeline.goToStart')}
      title={t('timeline.goToStartShortcut')}
      data-command="svg.timeline.start"
      onclick={() => editor.playback.seek(0)}><Icon name="start" /></button
    >
    <button
      class="transport-play"
      type="button"
      aria-label={t(playing ? 'timeline.pauseAnimation' : 'timeline.playAnimation')}
      title={t(playing ? 'timeline.pauseShortcut' : 'timeline.playShortcut')}
      data-command="svg.timeline.play"
      onclick={togglePlayback}><Icon name={playing ? 'pause' : 'play'} /></button
    >
    <button
      class={loop ? 'is-active' : ''}
      type="button"
      aria-label={t('timeline.loopPlayback')}
      aria-pressed={loop}
      title={t('timeline.loopPlayback')}
      data-command="svg.timeline.loop"
      onclick={() => editor.playback.setLoop(!loop)}><Icon name="loop" /></button
    >
    <button
      class={['auto-key-button', autoKey && 'is-recording']}
      type="button"
      aria-label={t('timeline.autoKey')}
      aria-pressed={autoKey}
      title={t('timeline.autoKeyHint')}
      data-command="svg.timeline.autoKey"
      onclick={() => editor.timeline.setAutoKey(!autoKey)}
      ><Icon name="record" /><span>{t('timeline.autoKey')}</span></button
    >
    <button
      class={['curves-button', editor.timeline.curves && 'is-active']}
      type="button"
      aria-pressed={editor.timeline.curves}
      title={t('curves.toggleHint')}
      data-command="svg.timeline.curves"
      onclick={() => (editor.timeline.curves = !editor.timeline.curves)}
      ><span>{t('curves.toggle')}</span></button
    >
  </div>

  <div class="timeline-transport-right">
    <output class="timeline-timecode" aria-label={t('timeline.currentTimeDuration')}>
      <span>{formatTimecode(currentTime, fps)}</span>
      <span class="timeline-time-total">/ {formatTimecode(duration, fps)}</span>
    </output>

    <!-- the playback shortcuts, here rather than over the artboard -->
    <div class="timeline-shortcut-hint" aria-label={t('canvas.shortcuts')}>
      <span title={t('canvas.play')}
        ><kbd>{t('shortcuts.keys.playPause')}</kbd> {t('canvas.play')}</span
      >
      <span title={t('canvas.stepFrame')}
        ><kbd>{t('shortcuts.keys.previousFrame')}</kbd> <kbd>{t('shortcuts.keys.nextFrame')}</kbd>
        {t('canvas.stepFrame')}</span
      >
    </div>

    <div class="timeline-settings">
      <TimingField
        label={t('timeline.duration')}
        value={Number((duration / 1000).toFixed(3))}
        min={0.001}
        step={0.1}
        suffix={t('timeline.secondsShort')}
        onCommit={(seconds) =>
          editor.document.execute(SetProjectTimingCommand({ duration: seconds * 1000 }))}
      />
      <TimingField
        label={t('timeline.frameRate')}
        value={fps}
        min={1}
        step={1}
        suffix={t('timeline.fpsShort')}
        onCommit={(nextFps) => editor.document.execute(SetProjectTimingCommand({ fps: nextFps }))}
      />
      <label class="timeline-setting timeline-loop" title={t('timeline.loopHint')}>
        <input
          type="checkbox"
          checked={projectLoop}
          onchange={(event) =>
            editor.document.execute(SetProjectTimingCommand({ loop: event.currentTarget.checked }))}
        />
        <span>{t('timeline.loop')}</span>
      </label>
      {#if editor.view.onionSkin}
        <!-- the onion skin's settings, with its lazy overlay (svg-bones.md, Onion skin) -->
        {#await import('../../anim-overlay') then { OnionSettings }}
          <OnionSettings />
        {:catch}
          <!-- offline without the overlay: no settings to show -->
        {/await}
      {/if}
      <span
        class="timeline-snap-status"
        role="img"
        aria-label={t('timeline.snapOn')}
        title={t('timeline.snapHint')}><Icon name="snap" /></span
      >
    </div>
  </div>
</div>
