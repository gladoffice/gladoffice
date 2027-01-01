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
  {#if !talk.lost}
    <span class="dot"></span>
    <span class="time" role="timer" aria-label={t('Recording')}>{clock(talk.elapsed)}</span>
    <span class="meter" aria-hidden="true"
      ><span class="level" style:width="{Math.round(talk.level * 100)}%"></span></span
    >
  {/if}
  <!-- there before its words, or they are not read -->
  <span class="said" role="status"
    >{talk.lost
      ? t('The microphone stopped. What was recorded is kept.')
      : talk.cameraLost
        ? t('The camera picture stopped. What was recorded is kept.')
        : ''}</span
  >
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

  /* an empty one takes no gap */
  .said:empty {
    position: absolute;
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
