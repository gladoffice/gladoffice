<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Check } from 'lucide'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import Segmented from '../ui/Segmented.svelte'

  /**
   * The Export dialog's Video and animated GIF options (docs/spec/editors.md, Video and animated
   * GIF export): the format, resolution, frame rate, seconds per page, sound and captions, and
   * the video's length
   */
  let {
    format,
    container = $bindable(),
    videoRes = $bindable(),
    videoFps = $bindable(),
    imageFormat = $bindable(),
    gifRes = $bindable(),
    gifFps = $bindable(),
    perPage = $bindable(),
    onSound,
    onCaptions,
    subtitleFile = $bindable(),
    designFamily,
    sizeTitle,
    canWriteWebp,
    videoDoc,
    soundOn,
    hasCaptions,
    captionsOn,
    summary,
  }: {
    /** Video or animated GIF */
    format: 'video' | 'gif'
    container: 'mp4' | 'webm'
    videoRes: '720' | '1080' | 'page'
    videoFps: '30' | '60'
    imageFormat: 'gif' | 'apng' | 'webp'
    gifRes: '360' | '480' | '720'
    gifFps: '10' | '15'
    perPage: '3' | '5' | '8' | '10'
    /** Sound was switched */
    onSound: (on: boolean) => void
    /** Captions were switched */
    onCaptions: (on: boolean) => void
    subtitleFile: boolean
    /** whether the document is a design (Page size resolution) */
    designFamily: boolean
    sizeTitle: (res: number | 'page') => string
    canWriteWebp: () => boolean
    /** whether the document is a video, whose scenes have their own lengths */
    videoDoc: boolean
    soundOn: boolean
    hasCaptions: boolean
    captionsOn: boolean
    summary: {
      time: string
      frames: number
      size: { width: number; height: number }
      gifMb: number
    } | null
  } = $props()
</script>

<div class="motion-options">
  {#if format === 'video'}
    <div class="option-row">
      <span class="option-label">{t('Export as')}</span>
      <Segmented
        options={[
          { value: 'mp4', label: 'MP4' },
          { value: 'webm', label: 'WebM' },
        ]}
        value={container}
        onChange={(c) => (container = c)}
      />
    </div>
    <div class="option-row">
      <span class="option-label">{t('Resolution')}</span>
      <Segmented
        options={[
          { value: '720' as const, label: '720p', title: sizeTitle(720) },
          { value: '1080' as const, label: '1080p', title: sizeTitle(1080) },
          ...(designFamily
            ? [{ value: 'page' as const, label: t('Page size'), title: sizeTitle('page') }]
            : []),
        ]}
        value={videoRes}
        onChange={(r) => (videoRes = r)}
      />
    </div>
    <div class="option-row">
      <span class="option-label">{t('Frame rate')}</span>
      <Segmented
        options={(['30', '60'] as const).map((f) => ({
          value: f,
          label: t('{n} fps', { n: f }),
        }))}
        value={videoFps}
        onChange={(f) => (videoFps = f)}
      />
    </div>
  {:else}
    <div class="option-row">
      <span class="option-label">{t('Export as')}</span>
      <Segmented
        options={[
          { value: 'gif' as const, label: 'GIF' },
          { value: 'apng' as const, label: 'APNG' },
          ...(canWriteWebp() ? [{ value: 'webp' as const, label: 'WebP' }] : []),
        ]}
        value={imageFormat}
        onChange={(f) => (imageFormat = f)}
      />
    </div>
    <div class="option-row">
      <span class="option-label">{t('Resolution')}</span>
      <Segmented
        options={(['360', '480', '720'] as const).map((r) => ({
          value: r,
          label: `${r}p`,
          title: sizeTitle(Number(r)),
        }))}
        value={gifRes}
        onChange={(r) => (gifRes = r)}
      />
    </div>
    <div class="option-row">
      <span class="option-label">{t('Frame rate')}</span>
      <Segmented
        options={(['10', '15'] as const).map((f) => ({
          value: f,
          label: t('{n} fps', { n: f }),
        }))}
        value={gifFps}
        onChange={(f) => (gifFps = f)}
      />
    </div>
  {/if}
  <!-- a video document's scenes have their own lengths (export/video/plan.ts) -->
  {#if !videoDoc}
    <div class="option-row">
      <span class="option-label">{t('Seconds per page')}</span>
      <Segmented
        options={(['3', '5', '8', '10'] as const).map((s) => ({
          value: s,
          label: t('{n} s', { n: s }),
        }))}
        value={perPage}
        onChange={(s) => (perPage = s)}
      />
    </div>
  {/if}
  {#if format === 'video'}
    <label class="toggle-row">
      <span class="option-label">{t('Sound')}</span>
      <input
        type="checkbox"
        class="sr-only"
        checked={soundOn}
        onchange={(e) => onSound(e.currentTarget.checked)}
        data-testid="export-sound"
      />
      <span aria-hidden="true" class="checkbox" class:on={soundOn}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
    </label>
  {/if}
  {#if hasCaptions}
    <label class="toggle-row">
      <span class="option-label">{t('Captions')}</span>
      <input
        type="checkbox"
        class="sr-only"
        checked={captionsOn}
        onchange={(e) => onCaptions(e.currentTarget.checked)}
        data-testid="export-captions"
      />
      <span aria-hidden="true" class="checkbox" class:on={captionsOn}>
        <Icon icon={Check} size={12} strokeWidth={3} />
      </span>
    </label>
    {#if format === 'video'}
      <label class="toggle-row">
        <span class="option-label">{t('Subtitle file (.srt)')}</span>
        <input
          type="checkbox"
          class="sr-only"
          bind:checked={subtitleFile}
          data-testid="export-subtitles"
        />
        <span aria-hidden="true" class="checkbox" class:on={subtitleFile}>
          <Icon icon={Check} size={12} strokeWidth={3} />
        </span>
      </label>
    {/if}
  {/if}
  {#if summary}
    <p class="note" data-video-summary>
      {t('{time} long, {frames} frames', { time: summary.time, frames: summary.frames })}
      · {summary.size.width} × {summary.size.height}px
    </p>
    {#if format === 'gif' && imageFormat === 'gif' && summary.gifMb > 15}
      <p class="video-note">
        {t('This GIF may be large (about {size} MB). A video is much smaller.', {
          size: summary.gifMb,
        })}
      </p>
    {/if}
  {/if}
</div>

<style>
  .note {
    font-size: 11px;
    line-height: 1.625;
    color: var(--color-ink-400);
  }

  .motion-options {
    margin-top: 1rem;
  }

  .motion-options > :global(:not(:last-child)) {
    margin-block-start: 0;
    margin-block-end: 0.75rem;
  }

  .toggle-row {
    display: flex;
    cursor: pointer;
    align-items: center;
    justify-content: space-between;
    -webkit-user-select: none;
    user-select: none;
  }

  /* visually hidden; the class name also keeps it out of the E2E reachability checks */
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border-width: 0;
  }

  .checkbox {
    display: flex;
    height: 18px;
    width: 18px;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-300);
    background-color: var(--color-surface);
    color: transparent;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .checkbox.on {
    border-color: var(--color-brand-600);
    background-color: var(--color-brand-600);
    color: var(--color-on-brand);
  }

  .video-note {
    font-size: 11px;
    line-height: 1.625;
    color: var(--color-ink-600);
  }

  .option-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .option-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700);
  }
</style>
