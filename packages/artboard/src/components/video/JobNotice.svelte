<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import type { Job } from './background-job.svelte'

  /**
   * The running job over the canvas (docs/spec/stt.md, 4; docs/spec/video.md, 15): its step,
   * percent and Cancel; when the video changed under a transcription, the question whether its
   * captions still go in.
   */
  let { job }: { job: Job } = $props()

  const text = $derived(
    job.step === 'watch'
      ? t('Looking for places to zoom in on… {percent}%', { percent: job.percent })
      : job.step === 'download'
        ? t('Downloading the speech model… {percent}%', { percent: job.percent })
        : job.step === 'transcribe'
          ? t('Transcribing… {percent}%', { percent: job.percent })
          : t('The video changed while its speech was transcribed. Replace the captions anyway?'),
  )
</script>

<div class="transcribing" data-transcribe-step={job.step}>
  {#if job.step !== 'changed'}<progress max="100" value={job.percent} aria-hidden="true"
    ></progress>{/if}
  <span role="status">{text}</span>
  {#if job.step === 'changed'}
    <button type="button" class="use" data-transcribe-replace onclick={() => job.replace()}
      >{t('Replace')}</button
    >
  {/if}
  <button type="button" data-transcribe-cancel onclick={job.cancel}>{t('Cancel')}</button>
</div>

<style>
  .transcribing {
    position: absolute;
    inset-inline: 1rem;
    bottom: 1rem;
    z-index: 30;
    display: flex;
    width: fit-content;
    max-width: calc(100% - 2rem);
    margin-inline: auto;
    align-items: center;
    gap: 0.75rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.5rem;
    background-color: var(--color-surface);
    color: var(--color-ink-800);
    font-size: 0.8125rem;
    box-shadow: 0 4px 12px var(--ab-black-10);
  }
  span {
    font-variant-numeric: tabular-nums;
  }
  progress {
    width: 6rem;
  }
  button {
    flex: none;
    padding: 0.25rem 0.5rem;
    border-radius: 0.25rem;
    color: var(--color-ink-700);
    cursor: pointer;
  }
  .use {
    color: var(--color-brand-600);
    font-weight: 600;
  }
  @media (hover: hover) {
    button:hover {
      background-color: var(--color-ink-50);
    }
  }
</style>
