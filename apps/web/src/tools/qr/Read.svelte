<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { inputFiles } from '@gladoffice/platform/browser'
  import { CameraChoice } from '@gladoffice/ui/svelte/camera-choice'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { Camera, ImageUp } from 'lucide'
  import { onDestroy } from 'svelte'
  import Found from './Found.svelte'
  import { loadReader, pictureOf, pixelsOf } from './picture'
  import { t, type QrKey } from './strings'

  /** ms between two looks at the camera's picture */
  const PAUSE = 120

  const camera = new CameraChoice({
    facingMode: 'environment',
    width: { ideal: 1280 },
    height: { ideal: 720 },
  })
  let texts = $state.raw<string[]>([])
  let problem = $state<QrKey>()
  let reading = $state(false)
  /** which picture is read: an earlier one that is ready later shows nothing */
  let turn = 0

  onDestroy(() => {
    turn++
    void camera.turn(false)
  })

  function start(): number {
    texts = []
    problem = undefined
    return ++turn
  }

  async function read(file: Blob) {
    void camera.turn(false)
    const mine = start()
    reading = true
    let failure: QrKey = 'notPicture'
    try {
      const picture = await pictureOf(file)
      failure = 'notRead'
      const found = await (await loadReader())(picture)
      if (mine !== turn) return
      texts = found
      if (!found.length) problem = 'noCode'
    } catch {
      if (mine === turn) problem = failure
    } finally {
      if (mine === turn) reading = false
    }
  }

  async function choose() {
    const [file] = await inputFiles({ accept: ['image/*'] })
    if (file) void read(file)
  }

  function useCamera(device?: string) {
    start()
    reading = false
    void camera.turn(true, device)
  }

  /** looks at the running camera until a code is read or it stops */
  function watch(stream: MediaStream) {
    return (video: HTMLVideoElement) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      let over = false
      video.srcObject = stream
      const look = async () => {
        try {
          const readQr = await loadReader()
          if (over) return
          const { videoWidth: width, videoHeight: height } = video
          const found = width ? await readQr(pixelsOf(video, width, height)) : []
          if (over) return
          if (!found.length) {
            timer = setTimeout(look, PAUSE)
            return
          }
          texts = found
        } catch {
          if (over) return
          problem = 'notRead'
        }
        void camera.turn(false)
      }
      void look()
      return () => {
        over = true
        clearTimeout(timer)
        video.srcObject = null
      }
    }
  }

  const pictureIn = (data: DataTransfer | null) =>
    [...(data?.files ?? [])].find(({ type }) => type.startsWith('image/'))
  function dragover(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
  }
  function drop(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return
    // handled here: the shell's drop leaves these files alone
    event.preventDefault()
    const picture = pictureIn(event.dataTransfer)
    if (picture) return void read(picture)
    void camera.turn(false)
    start()
    reading = false
    problem = 'notPicture'
  }
  function paste(event: ClipboardEvent) {
    const picture = pictureIn(event.clipboardData)
    if (!picture) return
    event.preventDefault()
    void read(picture)
  }
</script>

<svelte:window onpaste={paste} />
<svelte:document
  onvisibilitychange={() => {
    if (document.hidden) void camera.turn(false)
  }}
/>

<div class="tool-stack" data-file-drop ondragover={dragover} ondrop={drop} role="presentation">
  <div class="tool-panel source">
    {#if camera.stream}
      <video
        autoplay
        playsinline
        muted
        aria-label={t('cameraPicture')}
        data-qr-camera
        {@attach watch(camera.stream)}
      ></video>
      <p class="tool-note">{t('cameraHint')}</p>
      <div class="tool-row">
        {#if camera.devices.length > 1}
          <div class="tool-field">
            <label for="qr-camera">{t('camera')}</label>
            <Select
              id="qr-camera"
              value={camera.device}
              options={camera.devices.map(({ deviceId, label }, k) => ({
                value: deviceId,
                label: label || `${t('camera')} ${k + 1}`,
              }))}
              onchange={(event) => useCamera(event.currentTarget.value)}
            />
          </div>
        {/if}
        <button type="button" class="tool-button" onclick={() => void camera.turn(false)}
          >{t('stopCamera')}</button
        >
      </div>
    {:else}
      <div class="tool-row ways">
        <button type="button" class="tool-button primary" onclick={choose}
          ><Icon icon={ImageUp} size={18} />{t('choosePicture')}</button
        >
        <button
          type="button"
          class="tool-button"
          disabled={camera.asking}
          onclick={() => useCamera()}><Icon icon={Camera} size={18} />{t('useCamera')}</button
        >
      </div>
      <p class="tool-note">{t('dropHint')}</p>
    {/if}
  </div>

  <div class="tool-stack" aria-live="polite">
    {#if reading}
      <p class="tool-note">{t('reading')}</p>
    {:else if problem}
      <p class="tool-failure" data-qr-problem={problem}>{t(problem)}</p>
    {:else if camera.error}
      <p class="tool-failure" data-qr-problem={camera.error}>
        {t(camera.error === 'denied' ? 'cameraDenied' : 'cameraMissing')}
      </p>
    {/if}
    {#if texts.length > 1}<p class="tool-note">{t('found', { n: texts.length })}</p>{/if}
    {#each texts as text (text)}<Found {text} />{/each}
  </div>
</div>

<style>
  .source {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-5);
    text-align: center;
  }
  .ways {
    justify-content: center;
  }
  video {
    width: 100%;
    max-height: 60vh;
    border-radius: var(--radius-8);
    background: var(--surface-subtle);
    object-fit: contain;
  }
</style>
