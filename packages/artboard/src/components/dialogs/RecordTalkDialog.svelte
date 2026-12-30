<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Check } from 'lucide'
  import { untrack } from 'svelte'
  import { FEATURE_VIDEO } from '@gladoffice/platform/features'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import { TalkRecorder } from '../../talk/recorder.svelte'
  import { VIDEO_MAX } from '../../video/model'
  import { startPresenter, startShow } from '../actions'
  import { getEditorConfig } from '../config'
  import { offerRecording } from '../offer-recording'
  import { toast } from '../overlays.svelte'
  import { clock } from '../show/clock'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'
  import {
    canRecordVoice,
    deniedMicrophone,
    openMicrophone,
    releaseMicrophone,
  } from '../video/audio/record'

  /**
   * Record the presentation (docs/spec/editors/design-slide-tools.md, Record a talk): starts the
   * show with the microphone, keeps what was recorded when the show is over, and makes the
   * recording a video. It stays mounted behind the show it started.
   */
  const { saveExport, onBusy, onCreateDocument } = getEditorConfig()
  const open = $derived(ui.dialog === 'record-talk')
  const recording = $derived(editor.doc.recording)
  let presenter = $state(false)
  let asking = $state(false)
  let error = $state('')

  const close = () => {
    ui.dialog = null
    error = ''
  }

  async function record() {
    error = ''
    if (!canRecordVoice()) return void (error = t('This browser cannot record audio.'))
    asking = true
    let stream: MediaStream
    try {
      stream = await openMicrophone()
    } catch (e) {
      error = deniedMicrophone(e)
        ? t('Microphone access was denied. Allow it in the browser to record.')
        : t('The microphone could not be used.')
      return
    } finally {
      asking = false
    }
    // closed while the browser asked: the microphone goes off again at once
    if (!open || gone) return releaseMicrophone(stream)
    close()
    ui.talk = new TalkRecorder(stream)
    if (presenter) startPresenter()
    else startShow('current')
  }

  // the show is over, however it ended (Alt+F5 only hands it to presenter view)
  $effect(() => {
    if (ui.talk && !ui.presenting && !ui.presenter) untrack(finish)
  })
  async function finish() {
    const talk = ui.talk!
    ui.talk = null
    const ended = onBusy?.(t('Recording'))
    try {
      const kept = await talk.finish()
      if (gone) return
      if (!kept) return void toast(t('Nothing was recorded.'))
      editor.mapDocument((d) => {
        d.recording = kept.recording
      })
      if (kept.file) {
        const ext = /mp4/.test(kept.file.type) ? 'm4a' : /ogg/.test(kept.file.type) ? 'ogg' : 'webm'
        await offerRecording(saveExport, kept.file, `${t('Voice recording')}.${ext}`)
      }
      if (!gone) ui.dialog = 'record-talk'
    } finally {
      ended?.()
    }
  }
  $effect(() => (ui.talk ? onBusy?.(t('Recording')) : undefined))
  // the editor closes during the talk: the microphone goes off with it
  let gone = false
  $effect(() => () => {
    gone = true
    void ui.talk?.finish()
    ui.talk = null
  })

  /** the talk as a video, made when it is asked for; null when none of its slides is left */
  async function video() {
    const { talkVideo } = await import('../../talk/talk-video')
    const made = talkVideo(editor.documentNow)
    if (!made) error = t('None of the recorded slides is in this presentation any more.')
    return made
  }
  async function exportIt() {
    const doc = await video()
    if (!doc) return
    ui.exportDoc = doc
    ui.exportPreset = { format: 'mp4' }
    ui.dialog = 'export'
  }
  async function openIt() {
    const doc = await video()
    if (!doc) return
    close()
    await onCreateDocument?.(doc)
  }
  const tooLong = $derived((recording?.duration ?? 0) > VIDEO_MAX)
</script>

<Modal {open} onClose={close} title={t('Record the presentation')} width={440}>
  <div class="record-talk" data-record-talk>
    {#if recording}
      <div class="kept">
        <span>{t('Recorded: {time}', { time: clock(recording.duration) })}</span>
        <div class="kept-actions">
          <button type="button" data-talk-export onclick={exportIt}>{t('Export video')}</button>
          {#if FEATURE_VIDEO && onCreateDocument}
            <button
              type="button"
              data-talk-open
              disabled={tooLong}
              title={tooLong ? t('A video is at most 30 minutes long.') : undefined}
              onclick={openIt}>{t('Open as a video')}</button
            >
          {/if}
          <button
            type="button"
            data-talk-delete
            onclick={() =>
              editor.mapDocument((d) => {
                delete d.recording
              })}>{t('Delete')}</button
          >
        </div>
      </div>
    {/if}
    <p class="hint">
      {t(
        'Your voice, the slides and your clicks are recorded while you present, and kept in this presentation. Nothing leaves this device.',
      )}
      {#if recording}{t('Recording again replaces the recording.')}{/if}
    </p>
    <label class="with-presenter">
      <input type="checkbox" class="sr-only" bind:checked={presenter} data-talk-presenter />
      <span aria-hidden="true" class="artboard-checkbox" class:on={presenter}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
      {t('Presenter view')}
    </label>
    {#if error}<p role="alert" class="error">{error}</p>{/if}
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={close}>{t('Cancel')}</button>
      <button
        type="button"
        class="gladoffice-dialog-primary"
        data-talk-record
        disabled={asking}
        onclick={record}>{t('Record')}</button
      >
    </div>
  </div>
</Modal>

<style>
  .record-talk {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    font-size: 0.8125rem;
    color: var(--color-ink-700);
  }

  .kept {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.5rem;
    padding: 0.75rem;
  }

  .kept-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .kept-actions button {
    cursor: pointer;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    padding: 0.375rem 0.75rem;
  }

  .kept-actions button:disabled {
    cursor: default;
    opacity: 0.5;
  }

  @media (hover: hover) {
    .kept-actions button:not(:disabled):hover {
      background-color: var(--ab-hover);
    }
  }

  .hint {
    color: var(--color-ink-500);
    line-height: 1.5;
  }

  .error {
    color: var(--color-danger);
  }

  /* a second window: not on a phone (quality.md) */
  .with-presenter {
    display: none;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
  }

  @media (width >= 40rem) {
    .with-presenter {
      display: flex;
    }
  }

  .sr-only:focus-visible + .artboard-checkbox {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
