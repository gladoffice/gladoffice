<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { t } from '../../i18n'
  import { RATE_MAX, RATE_MIN, SPEEDS } from '../../video/media-clip'
  import { typedUnit } from '../ui/typed-unit'

  /**
   * A clip's Speed (docs/spec/video.md, 4 and 11): the usual speeds in a menu and the exact
   * rate in a number field, 0.25 to 4; a video's clip fields and an audio clip's popover.
   * `onChange` gets a rate above 0 (the caller fits it).
   */
  let { rate, onChange }: { rate: number; onChange: (rate: number) => void } = $props()

  const speeds = $derived(
    (SPEEDS as readonly number[]).includes(rate) ? SPEEDS : [...SPEEDS, rate].sort((a, b) => a - b),
  )
  const commit = (v: string) => {
    const n = Number(v)
    if (Number.isFinite(n) && n > 0) onChange(n)
  }
</script>

<div class="speed-field">
  <span class="speed-label" aria-hidden="true">{t('Speed')}</span>
  <Select
    value={String(rate)}
    options={speeds.map((s) => ({ value: String(s), label: `${s}×` }))}
    aria-label={t('Speed')}
    data-clip-speed=""
    onchange={(e) => commit(e.currentTarget.value)}
  />
  <UnitBox unit="×">
    {#snippet children(unitId)}
      <input
        type="text"
        inputmode="decimal"
        {@attach typedUnit('×')}
        min={RATE_MIN}
        max={RATE_MAX}
        step="0.05"
        value={rate}
        class="rate artboard-number"
        aria-label={t('Speed')}
        aria-describedby={unitId}
        data-clip-rate
        onchange={(e) => commit(e.currentTarget.value)}
      />
    {/snippet}
  </UnitBox>
</div>

<style>
  .speed-field {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .speed-label {
    color: var(--color-ink-500);
  }

  .rate {
    width: 4.25rem;
  }

  /* the field 28 px high, as the clip fields beside it (the Select's trigger is 28 px too) */
  input {
    height: 28px;
  }
</style>
