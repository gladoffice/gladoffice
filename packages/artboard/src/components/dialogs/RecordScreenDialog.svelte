<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../../i18n'
  import { openScreen } from '../../media/screenRecording'
  import { CAMERA_VIDEO } from '../../talk/camera'
  import { CameraChoice } from '@gladoffice/ui/svelte/camera-choice'
  import { getEditorConfig } from '../config'
  import Choice from '../ui/Choice.svelte'
  import Modal from '../ui/Modal.svelte'
  import { ui } from '../uiState.svelte'
  import { deniedMicrophone, openMicrophone, releaseMicrophone } from '../video/audio/record'
  import CameraPicture from './CameraPicture.svelte'
  import { recordScene } from './record-screen'

  /** Record the screen as a scene of a video (docs/spec/video.md, 15). */
  const config = getEditorConfig()
  const open = $derived(ui.dialog === 'record-screen')
  let voice = $state(false)
  let zoom = $state(true)
  let asking = $state(false)
  let error = $state('')
  const camera = new CameraChoice(CAMERA_VIDEO)

  /** which opening of the dialog it is: a permission given after it closed starts nothing */
  let turn = 0
  // however the dialog closes the camera goes off; Record has taken it before
  $effect(() => {
    if (!open) return
    return () => {
      turn++
      error = ''
      untrack(() => void camera.turn(false))
    }
  })

  async function record() {
    error = ''
    asking = true
    const mine = turn
    try {
      // first: the browser shares a screen only right after a press
      const screen = await openScreen().catch(() => null)
      if (!screen) return
      const sound = voice
        ? await openMicrophone().catch((e: unknown) => {
            error = deniedMicrophone(e)
              ? t('Microphone access was denied. Allow it in the browser to record.')
              : t('The microphone could not be used.')
          })
        : undefined
      if (mine !== turn || (voice && !sound)) {
        releaseMicrophone(screen)
        if (sound) releaseMicrophone(sound)
        return
      }
      const picture = camera.take()
      ui.dialog = null
      void recordScene({ screen, voice: sound || undefined, camera: picture }, zoom, config)
    } finally {
      asking = false
    }
  }
</script>

<Modal {open} onClose={() => (ui.dialog = null)} title={t('Record the screen')} width={440}>
  <div class="record-screen" data-record-screen>
    <p class="hint">
      {t(
        'The screen, window or tab you share becomes a scene of this video; after 10 minutes it goes on in the next one. Nothing leaves this device.',
      )}
    </p>
    <Choice
      checked={voice}
      label={t('Microphone')}
      change={(on) => (voice = on)}
      data-screen-voice
    />
    <CameraPicture {camera} />
    <Choice
      checked={zoom}
      label={t('Zoom in where things happen')}
      change={(on) => (zoom = on)}
      data-screen-zoom
    />
    {#if error}<p role="alert" class="error">{error}</p>{/if}
    <div class="gladoffice-dialog-actions">
      <button type="button" onclick={() => (ui.dialog = null)}>{t('Cancel')}</button>
      <button
        type="button"
        class="gladoffice-dialog-primary"
        data-screen-record
        disabled={asking || camera.asking}
        onclick={record}>{t('Record')}</button
      >
    </div>
  </div>
</Modal>

<style>
  .record-screen {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    font-size: 0.8125rem;
    color: var(--color-ink-700);
  }

  .hint {
    color: var(--color-ink-500);
    line-height: 1.5;
  }

  .error {
    color: var(--color-danger);
  }
</style>
