<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import { getEditorConfig } from '../config'
  import { ui } from '../uiState.svelte'

  const { onBusy } = getEditorConfig()

  /** Insert › Screen Recording in progress: how long, and Stop */
  let seconds = $state(0)
  $effect(() => {
    if (!ui.recording) return
    seconds = 0
    const timer = setInterval(() => (seconds += 1), 1000)
    return () => clearInterval(timer)
  })
  $effect(() => (ui.recording ? onBusy?.(t('Recording')) : undefined))
</script>

{#if ui.recording}
  <div role="status" data-recording class="recording-bar">
    <span class="rec-dot"></span>
    {t('Recording')}
    <span class="rec-time">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
    <button
      type="button"
      data-recording-stop
      class="recording-stop"
      onclick={() => ui.recording?.stop()}>{t('Stop recording')}</button
    >
  </div>
{/if}

<style>
  .recording-bar {
    position: fixed;
    top: 0.75rem;
    left: 50%;
    z-index: 130;
    display: flex;
    translate: -50% 0;
    align-items: center;
    gap: 0.75rem;
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-scrim) 90%, transparent);
    padding-inline: 1rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-on-scrim);
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .rec-dot {
    height: 0.625rem;
    width: 0.625rem;
    animation: ab-pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-danger);
  }

  .rec-time {
    font-variant-numeric: tabular-nums;
  }

  .recording-stop {
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-on-scrim) 15%, transparent);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
  }

  @media (hover: hover) {
    .recording-stop:hover {
      background-color: color-mix(in oklab, var(--color-on-scrim) 25%, transparent);
    }
  }
</style>
