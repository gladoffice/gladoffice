<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import { ui } from '../uiState.svelte'

  /** Insert › Screen Recording in progress: how long, and Stop */
  let seconds = $state(0)
  $effect(() => {
    if (!ui.recording) return
    seconds = 0
    const timer = setInterval(() => (seconds += 1), 1000)
    return () => clearInterval(timer)
  })
</script>

{#if ui.recording}
  <div
    role="status"
    data-recording
    class="fixed left-1/2 top-3 z-[130] flex -translate-x-1/2 items-center gap-3 rounded-full bg-scrim/90 px-4 py-2 text-xs font-semibold text-on-scrim shadow-lg"
  >
    <span class="h-2.5 w-2.5 animate-pulse rounded-full bg-danger"></span>
    {t('Recording')}
    <span class="tabular-nums"
      >{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span
    >
    <button
      type="button"
      data-recording-stop
      class="rounded-full bg-on-scrim/15 px-3 py-1 hover:bg-on-scrim/25"
      onclick={() => ui.recording?.stop()}>{t('Stop recording')}</button
    >
  </div>
{/if}
