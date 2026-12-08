<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { t } from '../../i18n'
  import type { MediaElement } from '../../types'
  import { clipSettings } from '../../video/model'
  import { setMediaClip } from '../../video/ops'
  import SpeedField from './SpeedField.svelte'
  import { typedUnit } from '../ui/typed-unit'

  /**
   * A video's clip settings (docs/spec/video.md, 11): Speed, Mute, Fade in and Fade out,
   * and with `full` (the bar's menu) Volume and Loop, which the media toolbar has of its
   * own. Each change is one undo step.
   */
  let { el, full = false }: { el: MediaElement; full?: boolean } = $props()

  const clip = $derived(clipSettings(el))
  const seconds = (ms: number) => Math.round(ms / 100) / 10
  const ms = (v: string) => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : undefined
  }
</script>

<div class="fields" data-clip-fields>
  <SpeedField rate={clip.rate} onChange={(rate) => setMediaClip(el.id, { rate })} />
  <label class="check field">
    <input
      type="checkbox"
      checked={clip.muted}
      data-clip-mute
      onchange={(e) => setMediaClip(el.id, { muted: e.currentTarget.checked || undefined })}
    />
    <span>{t('Mute')}</span>
  </label>
  {#if full}
    <label class="field">
      <span class="field-label">{t('Volume')}</span>
      <input
        type="range"
        min="0"
        max="100"
        value={Math.round((el.volume ?? 1) * 100)}
        class="volume artboard-range"
        aria-label={t('Volume')}
        onchange={(e) => setMediaClip(el.id, { volume: Number(e.currentTarget.value) / 100 })}
      />
    </label>
  {/if}
  <label class="field">
    <span class="field-label">{t('Fade in')}</span>
    <UnitBox unit="s">
      {#snippet children(unitId)}
        <input
          type="text"
          inputmode="decimal"
          min="0"
          step="0.1"
          {@attach typedUnit('s')}
          value={seconds(clip.fadeIn)}
          class="fade artboard-number"
          data-clip-fade-in
          aria-describedby={unitId}
          onchange={(e) => setMediaClip(el.id, { fadeIn: ms(e.currentTarget.value) })}
        />
      {/snippet}
    </UnitBox>
  </label>
  <label class="field">
    <span class="field-label">{t('Fade out')}</span>
    <UnitBox unit="s">
      {#snippet children(unitId)}
        <input
          type="text"
          inputmode="decimal"
          min="0"
          step="0.1"
          {@attach typedUnit('s')}
          value={seconds(clip.fadeOut)}
          class="fade artboard-number"
          data-clip-fade-out
          aria-describedby={unitId}
          onchange={(e) => setMediaClip(el.id, { fadeOut: ms(e.currentTarget.value) })}
        />
      {/snippet}
    </UnitBox>
  </label>
  {#if full}
    <label class="check field">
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
  .fields {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  .field {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .field-label {
    color: var(--color-ink-500);
  }

  /* the number and its unit inside */
  .fade {
    width: 3.75rem;
  }

  .volume {
    width: 5rem;
  }

  /* fields 28 px high (the speed menu: SpeedField), the slider 24 px, a checkbox's row 28 px */
  .fields .artboard-number {
    height: 28px;
  }
  .fields input[type='range'] {
    height: 24px;
  }
  .fields .check {
    min-height: 28px;
  }
  .fields input[type='checkbox'],
  .fields input[type='range'] {
    cursor: pointer;
  }
</style>
