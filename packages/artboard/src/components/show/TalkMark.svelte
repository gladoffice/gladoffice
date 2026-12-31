<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import type { TalkRecorder } from '../../talk/recorder.svelte'
  import { clock } from './clock'

  /** a talk being recorded (docs/spec/editors/design-slide-tools.md, Record a talk): the time
   * and the voice's level, or that the microphone or the camera went away; never in the video */
  let { talk }: { talk: TalkRecorder } = $props()
</script>

<div class="talk-mark" data-talk-mark>
  {#if talk.lost}
    <span role="status">{t('The microphone stopped. What was recorded is kept.')}</span>
  {:else}
    <span class="dot"></span>
    <span class="time" aria-label={t('Recording')}>{clock(talk.elapsed)}</span>
    <span class="meter" aria-hidden="true"
      ><span class="level" style:width="{Math.round(talk.level * 100)}%"></span></span
    >
    {#if talk.cameraLost}
      <span role="status">{t('The camera picture stopped. What was recorded is kept.')}</span>
    {/if}
  {/if}
</div>

<style>
  .talk-mark {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    background-color: color-mix(in oklab, var(--color-scrim) 90%, transparent);
    padding: 0.375rem 0.75rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-on-scrim);
  }

  .dot {
    height: 0.625rem;
    width: 0.625rem;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-danger);
  }

  .time {
    font-variant-numeric: tabular-nums;
  }

  .meter {
    height: 0.25rem;
    width: 3rem;
    overflow: hidden;
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-on-scrim) 25%, transparent);
  }

  .level {
    display: block;
    height: 100%;
    background-color: var(--color-on-scrim);
  }
</style>
