<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    CircleDot,
    DiamondPlus,
    Pause,
    Play,
    Repeat,
    StepBack,
    StepForward,
    ZoomIn,
    ZoomOut,
  } from 'lucide'
  import { FRAME_RATES } from '@gladoffice/scene3d-core/anim'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { uiLang } from '@gladoffice/i18n/lazy-strings'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { ZOOM, type TimelineState } from './model.svelte'

  /** The timeline's transport row (docs/spec/scene3d.md, Phase 2: animation › Timeline). */
  let { timeline }: { timeline: TimelineState } = $props()
  const uid = $props.id()
  const s = $derived(timeline)
  const t = $derived(s.strings)

  const seconds = $derived(
    new Intl.NumberFormat(s.lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      s.time,
    ),
  )
  const readout = $derived(
    t.tlTime.replace('{seconds}', seconds).replace('{frame}', String(s.frame)),
  )
  /** a control's name and its key, in the system's form (quality.md, Shortcut display) */
  const tip = (label: string, key: string) => `${label} (${platformShortcuts(key, uiLang(s.lang))})`
</script>

<div class="tl-transport" role="toolbar" aria-label={t.tlTimeline}>
  <button
    type="button"
    class="tl-button"
    aria-label={t.tlPrevFrame}
    title={tip(t.tlPrevFrame, ',')}
    data-testid="tl-prev"
    onclick={() => s.step(-1)}><Icon icon={StepBack} size={16} /></button
  >
  <button
    type="button"
    class="tl-button"
    aria-label={s.playing ? t.tlPause : t.tlPlay}
    title={tip(s.playing ? t.tlPause : t.tlPlay, t.tlSpace)}
    aria-pressed={s.playing}
    data-testid="tl-play"
    onclick={() => s.togglePlay()}><Icon icon={s.playing ? Pause : Play} size={16} /></button
  >
  <button
    type="button"
    class="tl-button"
    aria-label={t.tlNextFrame}
    title={tip(t.tlNextFrame, '.')}
    data-testid="tl-next"
    onclick={() => s.step(1)}><Icon icon={StepForward} size={16} /></button
  >
  <button
    type="button"
    class="tl-button"
    aria-label={t.tlLoop}
    title={t.tlLoop}
    aria-pressed={s.loop}
    data-testid="tl-loop"
    onclick={() => s.setLoop(!s.loop)}><Icon icon={Repeat} size={16} /></button
  >
  <output class="tl-readout" aria-live="off" data-testid="tl-time">{readout}</output>
  <span class="tl-sep"></span>
  <label class="tl-field" title={t.tlDuration}
    >{t.tlDuration}
    <input
      type="number"
      min="1"
      max="600"
      step="0.5"
      value={s.duration}
      data-testid="tl-duration"
      onchange={(e) => void s.setDuration(Number(e.currentTarget.value))}
    /></label
  >
  <div class="tl-field" title={t.tlFps}>
    <span id="{uid}-fps">{t.tlFps}</span>
    <Select
      labelledby="{uid}-fps"
      value={s.fps}
      options={FRAME_RATES.map((rate) => ({ value: rate, label: String(rate) }))}
      data-testid="tl-fps"
      onchange={(e) => void s.setFps(Number(e.currentTarget.value))}
    />
  </div>
  <span class="tl-sep"></span>
  <button
    type="button"
    class="tl-button tl-auto"
    aria-label={t.tlAutoKey}
    title={t.tlAutoKeyTip}
    aria-pressed={s.autoKey}
    data-testid="tl-autokey"
    onclick={() => (s.autoKey = !s.autoKey)}
    ><Icon icon={CircleDot} size={16} /><span>{t.tlAutoKey}</span></button
  >
  <button
    type="button"
    class="tl-button"
    aria-label={t.tlSetKey}
    title={tip(t.tlSetKey, 'K')}
    data-testid="tl-setkey"
    onclick={() => void s.setKey()}
    ><Icon icon={DiamondPlus} size={16} /><span>{t.tlSetKey}</span></button
  >
  <span class="tl-grow"></span>
  <button
    type="button"
    class="tl-button"
    aria-label={t.tlZoomOut}
    title={tip(t.tlZoomOut, t.tlWheel)}
    disabled={s.zoom <= ZOOM.min}
    data-testid="tl-zoom-out"
    onclick={() => s.zoomBy(1 / ZOOM.step)}><Icon icon={ZoomOut} size={16} /></button
  >
  <button
    type="button"
    class="tl-button"
    aria-label={t.tlZoomIn}
    title={tip(t.tlZoomIn, t.tlWheel)}
    disabled={s.zoom >= ZOOM.max}
    data-testid="tl-zoom-in"
    onclick={() => s.zoomBy(ZOOM.step)}><Icon icon={ZoomIn} size={16} /></button
  >
</div>

<style>
  .tl-transport {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px;
    padding: 2px 4px;
    border-bottom: 1px solid var(--border);
    background: var(--chrome-bg);
  }
  .tl-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 28px;
    min-width: 28px;
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .tl-button:hover:not(:disabled) {
    background: var(--bg-hover);
  }
  .tl-button[aria-pressed='true'] {
    border-color: var(--tl-accent);
    background: var(--tl-accent);
    color: var(--tl-on-accent);
  }
  .tl-button:disabled {
    opacity: var(--disabled-opacity);
  }
  .tl-readout {
    min-width: 128px;
    padding: 0 8px;
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
  }
  .tl-field {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 4px;
    color: var(--text-secondary);
  }
  .tl-field input {
    width: 64px;
    padding: 2px 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .tl-sep {
    width: 1px;
    height: 20px;
    margin: 0 4px;
    background: var(--border);
  }
  .tl-grow {
    flex: 1;
  }
</style>
