<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { t } from '../../i18n'
  import type { CameraChoice } from '@gladoffice/ui/svelte/camera-choice'
  import Choice from '../ui/Choice.svelte'

  /**
   * The camera before a recording: its box, its picture and which one it is
   * (docs/spec/editors/design-slide-tools.md, Record a talk; docs/spec/video.md, 15).
   */
  const { camera, hint }: { camera: CameraChoice; hint?: string } = $props()
</script>

<Choice
  checked={!!camera.stream || camera.asking}
  label={t('Camera|webcam')}
  change={(on) => void camera.turn(on)}
  data-talk-camera
/>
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
          label={t('Camera|webcam')}
          data-talk-device
          value={camera.device}
          options={camera.devices.map((d) => ({ value: d.deviceId, label: d.label }))}
          onchange={(e) => void camera.turn(true, e.currentTarget.value)}
        />
      {/if}
      {#if hint}<p class="hint">{hint}</p>{/if}
    </div>
  </div>
{:else if camera.error}
  <p role="alert" class="error">
    {camera.error === 'denied'
      ? t('Camera access was denied. Allow it in the browser to use it.')
      : t('The camera could not be used.')}
  </p>
{/if}

<style>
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

  .hint {
    color: var(--color-ink-500);
    line-height: 1.5;
  }

  .error {
    color: var(--color-danger);
  }
</style>
