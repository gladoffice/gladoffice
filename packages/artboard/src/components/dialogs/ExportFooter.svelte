<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { ClipboardCopy } from 'lucide'
  import { canCopyEditorError } from '@gladoffice/platform/error-report'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'

  /** The Export dialog's footer: the progress, Export and a failure stay in view below the options */
  let {
    frames,
    exporting,
    progress,
    failure,
    copyImage,
    onExport,
    onCancel,
    onReport,
    onCopy,
  }: {
    /** frames done while a video is made */
    frames: { done: number; total: number; realtime: boolean } | null
    exporting: boolean
    progress: string | null
    /** why the last export failed */
    failure: string | null
    /** whether Copy this page as an image is offered */
    copyImage: boolean
    onExport: () => void
    /** stop the video being made */
    onCancel: () => void
    /** Report on GitHub */
    onReport: () => void
    onCopy: () => void
  } = $props()
</script>

{#if frames}
  <!-- a video in the making: frames done of all, and Cancel -->
  <div class="progress-box" data-video-progress>
    <progress
      class="video-progress"
      aria-label={t('Exporting…')}
      max={frames.total || 1}
      value={frames.done}
    ></progress>
    <div class="artboard-option-row wide-gap">
      <span class="frame-count">
        {frames.realtime
          ? t('Recording in real time, frame {n} of {total}', {
              n: frames.done,
              total: frames.total,
            })
          : t('Frame {n} of {total}', { n: frames.done, total: frames.total })}
      </span>
      <button
        type="button"
        onclick={onCancel}
        class="cancel"
        data-command="dialog.export-footer.Cancel"
      >
        {t('Cancel')}
      </button>
    </div>
  </div>
{:else}
  <button
    type="button"
    disabled={exporting}
    aria-busy={exporting}
    onclick={onExport}
    class="export"
    data-command="dialog.export.Export"
  >
    {exporting ? (progress ?? t('Exporting…')) : t('Export')}
  </button>
{/if}
{#if failure}
  <p role="alert" class="failure">
    {failure}
    {#if canCopyEditorError()}
      <button
        type="button"
        class="report"
        onclick={onReport}
        data-command="dialog.export-footer.Report on GitHub">{t('Report on GitHub')}</button
      >
    {/if}
  </p>
{/if}
{#if copyImage}
  <button
    type="button"
    disabled={exporting}
    onclick={onCopy}
    class="copy-image"
    data-command="dialog.export-footer.Copy this page as an image"
  >
    <Icon icon={ClipboardCopy} size={14} />
    {t('Copy this page as an image')}
  </button>
{/if}

<style>
  .wide-gap {
    gap: 0.75rem;
  }

  .progress-box > :global(:not(:last-child)) {
    margin-block-start: 0;
    margin-block-end: 0.5rem;
  }

  .frame-count {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .cancel {
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .cancel:hover {
      background-color: var(--color-ink-50);
    }
  }

  .export {
    width: 100%;
    border-radius: 0.75rem;
    background-color: var(--color-brand-600);
    padding-block: 0.625rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 600;
    color: var(--color-on-brand);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .export:hover {
      background-color: var(--color-brand-700);
    }
  }

  .failure {
    margin-top: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-600);
  }

  .report {
    margin-left: 0.25rem;
    cursor: pointer;
    text-decoration-line: underline;
  }

  .copy-image {
    margin-top: 0.5rem;
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .copy-image:hover {
      background-color: var(--color-ink-50);
    }
  }

  /* the video's native progress bar, drawn in the editor's tokens */
  .video-progress {
    height: 0.5rem;
    width: 100%;
    overflow: hidden;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-100);
    display: block;
    border: 0;
    appearance: none;
    color: var(--color-brand-600);
  }
  .video-progress::-webkit-progress-bar {
    background: var(--color-ink-100);
  }
  .video-progress::-webkit-progress-value {
    border-radius: 9999px;
    background: var(--color-brand-600);
    transition: inline-size 0.15s;
  }
  .video-progress::-moz-progress-bar {
    border-radius: 9999px;
    background: var(--color-brand-600);
  }
  @media (prefers-reduced-motion: reduce) {
    .video-progress::-webkit-progress-value {
      transition: none;
    }
  }
</style>
