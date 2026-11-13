<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import type { MediaElement } from '../../types'
  import { RATE_MAX, RATE_MIN, SPEEDS } from '../../video/media-clip'
  import { clipSettings } from '../../video/model'
  import { setMediaClip } from '../../video/ops'

  /**
   * A video's clip settings (docs/spec/video.md, 11): Speed, Mute, Fade in and Fade out,
   * and with `full` (the bar's menu) Volume and Loop, which the media toolbar has of its
   * own. Each change is one undo step.
   */
  let { el, full = false }: { el: MediaElement; full?: boolean } = $props()

  const clip = $derived(clipSettings(el))
  const speeds = $derived(
    (SPEEDS as readonly number[]).includes(clip.rate)
      ? SPEEDS
      : [...SPEEDS, clip.rate].sort((a, b) => a - b),
  )
  const seconds = (ms: number) => Math.round(ms / 100) / 10
  const ms = (v: string) => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : undefined
  }
  const rate = (v: string) => {
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) setMediaClip(el.id, { rate: n })
  }
</script>

<div class="fields flex flex-wrap items-center gap-2 text-xs text-ink-700" data-clip-fields>
  <label class="flex items-center gap-1">
    <span class="text-ink-500">{t('Speed')}</span>
    <select
      class="rounded border border-ink-200 bg-surface px-1 py-0.5"
      value={String(clip.rate)}
      aria-label={t('Speed')}
      data-clip-speed
      onchange={(e) => rate(e.currentTarget.value)}
    >
      {#each speeds as s (s)}
        <option value={String(s)}>{s}×</option>
      {/each}
    </select>
    <input
      type="number"
      min={RATE_MIN}
      max={RATE_MAX}
      step="0.05"
      value={clip.rate}
      class="w-14 rounded border border-ink-200 bg-surface px-1"
      aria-label={t('Speed (×)')}
      onchange={(e) => rate(e.currentTarget.value)}
    />
  </label>
  <label class="check flex items-center gap-1">
    <input
      type="checkbox"
      checked={clip.muted}
      data-clip-mute
      onchange={(e) => setMediaClip(el.id, { muted: e.currentTarget.checked || undefined })}
    />
    <span>{t('Mute')}</span>
  </label>
  {#if full}
    <label class="flex items-center gap-1">
      <span class="text-ink-500">{t('Volume')}</span>
      <input
        type="range"
        min="0"
        max="100"
        value={Math.round((el.volume ?? 1) * 100)}
        class="w-20"
        aria-label={t('Volume')}
        onchange={(e) => setMediaClip(el.id, { volume: Number(e.currentTarget.value) / 100 })}
      />
    </label>
  {/if}
  <label class="flex items-center gap-1">
    <span class="text-ink-500">{t('Fade in (s)')}</span>
    <input
      type="number"
      min="0"
      step="0.1"
      value={seconds(clip.fadeIn)}
      class="w-12 rounded border border-ink-200 bg-surface px-1"
      data-clip-fade-in
      onchange={(e) => setMediaClip(el.id, { fadeIn: ms(e.currentTarget.value) })}
    />
  </label>
  <label class="flex items-center gap-1">
    <span class="text-ink-500">{t('Fade out (s)')}</span>
    <input
      type="number"
      min="0"
      step="0.1"
      value={seconds(clip.fadeOut)}
      class="w-12 rounded border border-ink-200 bg-surface px-1"
      data-clip-fade-out
      onchange={(e) => setMediaClip(el.id, { fadeOut: ms(e.currentTarget.value) })}
    />
  </label>
  {#if full}
    <label class="check flex items-center gap-1">
      <input
        type="checkbox"
        checked={!!el.loop}
        onchange={(e) => setMediaClip(el.id, { loop: e.currentTarget.checked })}
      />
      <span>{t('Loop')}</span>
    </label>
  {/if}
</div>

<style>
  /* fields and the speed menu 28 px high, the slider 24 px, a checkbox's row 28 px */
  .fields select,
  .fields input[type='number'] {
    height: 28px;
  }
  .fields input[type='range'] {
    height: 24px;
  }
  .fields .check {
    min-height: 28px;
  }
  .fields select,
  .fields input[type='checkbox'],
  .fields input[type='range'] {
    cursor: pointer;
  }
</style>
