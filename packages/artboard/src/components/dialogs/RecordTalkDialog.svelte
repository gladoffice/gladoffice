<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Check } from 'lucide'
  import { untrack } from 'svelte'
  import { FEATURE_VIDEO } from '@gladoffice/platform/features'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { locale, t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import { CameraChoice } from '../../talk/camera-choice.svelte'
  import { CAMERA_MB_A_MINUTE, recordingBytes } from '../../talk/camera'
  import { TalkRecorder } from '../../talk/recorder.svelte'
  import { shownAt, withRetake } from '../../talk/retake'
  import { SCENE_MIN, VIDEO_MAX } from '../../video/model'
  import { startPresenter, startShow } from '../actions'
  import { getEditorConfig } from '../config'
  import { toast } from '../overlays.svelte'
  import { clock } from '../show/clock'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'
  import TalkCameraLook from './TalkCameraLook.svelte'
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
  const { onBusy, onCreateDocument } = getEditorConfig()
  const open = $derived(ui.dialog === 'record-talk')
  const recording = $derived(editor.doc.recording)
  let presenter = $state(false)
  let asking = $state(false)
  let error = $state('')

  const camera = new CameraChoice()
  /** which opening of the dialog it is: a permission given after it closed starts nothing */
  let turn = 0
  // however the dialog closes the camera goes off; Record has taken it before
  $effect(() => {
    if (open) return
    turn++
    untrack(() => void camera.turn(false))
  })

  const close = () => {
    ui.dialog = null
    error = ''
  }

  /** `retake`: the slide the editor is on, in place of what was recorded of it */
  async function record(retake = false) {
    error = ''
    if (!canRecordVoice()) return void (error = t('This browser cannot record audio.'))
    asking = true
    const mine = turn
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
    if (mine !== turn || !open || gone) return releaseMicrophone(stream)
    const picture = camera.take()
    const { corner, size, shape } = recording?.camera ?? {}
    const look = { ...(corner && { corner }), ...(size && { size }), ...(shape && { shape }) }
    close()
    ui.talk = new TalkRecorder(stream, {
      retake,
      ...(picture ? { camera: { stream: picture, look } } : {}),
    })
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
      let made = await talk.finish()
      if (gone) return
      const page = made?.slides[0]!.page
      const again = talk.retake && page && recording ? shownAt(recording, page) : undefined
      // left at once, or without a sound, a slide keeps what was recorded of it before
      const nothing = again !== undefined && (!made?.voice || made.duration < SCENE_MIN)
      if (!made || again === -1 || nothing) return void toast(t('Nothing was recorded.'))
      if (again !== undefined) {
        made = withRetake(recording!, again, made)
        // the show ended on the slide after it
        editor.setPageIndex(editor.doc.pages.findIndex((p) => p.id === page))
      }
      editor.mapDocument((d) => {
        d.recording = made
      })
      ui.dialog = 'record-talk'
    } finally {
      ended?.()
    }
  }
  $effect(() => (ui.talk ? onBusy?.(t('Recording')) : undefined))
  // the editor closes during the talk: the microphone goes off with it
  let gone = false
  $effect(() => () => {
    gone = true
    void camera.turn(false)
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
  async function playIt() {
    const doc = await video()
    if (!doc) return
    close()
    ui.playDoc = doc
    ui.presenting = true
  }
  async function openIt() {
    const doc = await video()
    if (!doc) return
    close()
    await onCreateDocument?.(doc)
  }
  const again = $derived(!!recording && shownAt(recording, editor.page.id) >= 0)
  const megabytes = (n: number) =>
    new Intl.NumberFormat(locale.current, {
      style: 'unit',
      unit: 'megabyte',
      maximumFractionDigits: n < 10 ? 1 : 0,
    }).format(n)
  const tooLong = $derived((recording?.duration ?? 0) > VIDEO_MAX)
</script>

{#snippet box(checked: boolean, label: string, change: (on: boolean) => void, name: string)}
  <input
    type="checkbox"
    class="sr-only"
    {checked}
    onchange={(e) => change(e.currentTarget.checked)}
    {...{ [`data-talk-${name}`]: '' }}
  />
  <span aria-hidden="true" class="artboard-checkbox" class:on={checked}>
    <Icon icon={Check} size={12} strokeWidth={3} />
  </span>
  {label}
{/snippet}

<Modal {open} onClose={close} title={t('Record the presentation')} width={440}>
  <div class="record-talk" data-record-talk>
    {#if recording}
      <div class="kept">
        <span data-talk-kept
          >{t('Recorded: {time}, {size} in this presentation', {
            time: clock(recording.duration),
            size: megabytes(recordingBytes(recording) / 1024 ** 2),
          })}</span
        >
        <div class="kept-actions">
          {#if FEATURE_VIDEO}
            <button type="button" data-talk-play onclick={playIt}>{t('Play')}</button>
          {/if}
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
          {#if again}
            <button
              type="button"
              data-talk-again
              disabled={asking || camera.asking}
              onclick={() => record(true)}
              >{t('Record slide {n} again', { n: editor.pageIndex + 1 })}</button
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
        {#if recording.camera}<TalkCameraLook camera={recording.camera} />{/if}
      </div>
    {/if}
    <p class="hint">
      {t(
        'Your voice, the slides and your clicks are recorded while you present, and kept in this presentation. Nothing leaves this device.',
      )}
      {#if recording}{t('Recording again replaces the recording.')}{/if}
    </p>
    <label class="choice with-presenter">
      {@render box(presenter, t('Presenter view'), (on) => (presenter = on), 'presenter')}
    </label>
    <label class="choice">
      {@render box(
        !!camera.stream || camera.asking,
        t('Camera'),
        (on) => void camera.turn(on),
        'camera',
      )}
    </label>
    {#if camera.stream}
      <div class="camera">
        <video
          data-talk-preview
          autoplay
          playsinline
          muted
          aria-label={t('Camera picture')}
          {@attach (node) => {
            node.srcObject = camera.stream
          }}
        ></video>
        <div class="camera-side">
          {#if camera.devices.length > 1}
            <Select
              label={t('Camera')}
              data-talk-device
              value={camera.device}
              options={camera.devices.map((d) => ({ value: d.deviceId, label: d.label }))}
              onchange={(e) => void camera.turn(true, e.currentTarget.value)}
            />
          {/if}
          <p class="hint">
            {t('Your picture is kept in this presentation too, about {size} a minute.', {
              size: megabytes(CAMERA_MB_A_MINUTE),
            })}
          </p>
        </div>
      </div>
    {:else if camera.error}
      <p role="alert" class="error">
        {camera.error === 'denied'
          ? t('Camera access was denied. Allow it in the browser to use it.')
          : t('The camera could not be used.')}
      </p>
    {/if}
    {#if error}<p role="alert" class="error">{error}</p>{/if}
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={close}>{t('Cancel')}</button>
      <button
        type="button"
        class="gladoffice-dialog-primary"
        data-talk-record
        disabled={asking || camera.asking}
        onclick={() => record()}>{t('Record')}</button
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

  .choice {
    display: flex;
    cursor: pointer;
    align-items: center;
    gap: 0.5rem;
  }

  /* a second window: not on a phone (quality.md) */
  @media (width < 40rem) {
    .with-presenter {
      display: none;
    }
  }

  .camera {
    display: flex;
    gap: 0.75rem;
  }

  .camera video {
    width: 10rem;
    aspect-ratio: 16 / 9;
    flex-shrink: 0;
    border-radius: 0.5rem;
    background-color: var(--color-show);
    object-fit: cover;
  }

  .camera-side {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.5rem;
  }

  .sr-only:focus-visible + .artboard-checkbox {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
