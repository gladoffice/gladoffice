<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /** The panel's Master tab (docs/spec/music/editor.md, Panel): reverb, master out, the
      limiter, compression, and whether the file keeps its instrument sounds
      (docs/spec/music.md, Instrument sounds as data). */
  import {
    DEFAULT_COMPRESSION,
    MASTER_RANGES,
    REVERB_RANGES,
    keepsSounds,
    type MusicDoc,
  } from '@gladoffice/music-core'
  import type { Params } from '@gladoffice/i18n'
  import { translate, type MusicKey, type MusicStrings } from './strings'

  let {
    doc,
    strings,
    apply,
  }: {
    doc: MusicDoc
    strings: MusicStrings
    /** run ops as one undoable step; false when they were refused */
    apply: (ops: unknown[]) => boolean
  } = $props()

  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  const number = (event: Event) => Number((event.currentTarget as HTMLInputElement).value)
  const checked = (event: Event) => (event.currentTarget as HTMLInputElement).checked
  const fixed = (value: number, step: number) =>
    step >= 1 ? String(Math.round(value)) : value.toFixed(step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3)
  const reverb = $derived(doc.master.reverb)
  const compression = $derived(doc.master.compression ?? DEFAULT_COMPRESSION)
</script>

<div class="music-panel-body" role="tabpanel" aria-label={t('master')}>
  <h2>{t('reverb')}</h2>
  {#each [['decay', 'reverbDecay', 0.05, REVERB_RANGES.decay], ['preDelayMs', 'reverbPreDelay', 1, REVERB_RANGES.preDelayMs], ['damping', 'reverbDamping', 0.01, REVERB_RANGES.damping], ['wet', 'reverbWet', 0.01, REVERB_RANGES.wet]] as const as [field, key, step, range] (field)}
    <label class="music-field">
      <span>{t(key)}</span>
      <input
        type="range"
        min={range.min}
        max={range.max}
        {step}
        value={reverb[field]}
        onchange={(event) => apply([{ op: 'setMaster', reverb: { [field]: number(event) } }])}
      />
      <output>{fixed(reverb[field], step)}</output>
    </label>
  {/each}
  <h2>{t('masterOut')}</h2>
  {#each [['driveDb', 'drive', MASTER_RANGES.driveDb], ['gainDb', 'gain', MASTER_RANGES.gainDb]] as const as [field, key, range] (field)}
    <label class="music-field">
      <span>{t(key)}</span>
      <input
        type="range"
        min={range.min}
        max={range.max}
        step="0.5"
        value={doc.master[field]}
        onchange={(event) => apply([{ op: 'setMaster', [field]: number(event) }])}
      />
      <output>{t('decibels', { value: fixed(doc.master[field], 0.1) })}</output>
    </label>
  {/each}
  <label class="music-check">
    <input
      type="checkbox"
      checked={doc.master.limiter}
      onchange={(event) => apply([{ op: 'setMaster', limiter: checked(event) }])}
    />
    <span>{t('limiter')}</span>
  </label>
  <label class="music-check">
    <input
      type="checkbox"
      checked={compression > 0}
      onchange={(event) =>
        apply([{ op: 'setMaster', compression: checked(event) ? DEFAULT_COMPRESSION : 0 }])}
    />
    <span>{t('compression')}</span>
  </label>
  {#if compression > 0}
    <label class="music-field">
      <span>{t('compressionAmount')}</span>
      <input
        type="range"
        min="0.1"
        max={MASTER_RANGES.compression.max}
        step="0.1"
        value={compression}
        onchange={(event) => apply([{ op: 'setMaster', compression: number(event) }])}
      />
      <output>{fixed(compression, 0.1)}</output>
    </label>
  {/if}
  <label class="music-check">
    <input
      type="checkbox"
      data-command="music.keepSounds"
      checked={keepsSounds(doc)}
      onchange={(event) => apply([{ op: 'setMaster', keepSounds: checked(event) }])}
    />
    <span>{t('keepSounds')}</span>
  </label>
</div>
