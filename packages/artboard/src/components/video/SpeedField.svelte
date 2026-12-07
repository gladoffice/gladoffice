<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { t } from '../../i18n'
  import { RATE_MAX, RATE_MIN, SPEEDS } from '../../video/media-clip'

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

<label class="speed-field">
  <span class="speed-label">{t('Speed')}</span>
  <select
    class="artboard-select"
    value={String(rate)}
    aria-label={t('Speed')}
    data-clip-speed
    onchange={(e) => commit(e.currentTarget.value)}
  >
    {#each speeds as s (s)}
      <option value={String(s)}>{s}×</option>
    {/each}
  </select>
  <UnitBox unit="×">
    {#snippet children(unitId)}
      <input
        type="number"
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
</label>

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

  /* the menu and the field 28 px high, as the clip fields beside them */
  select,
  input {
    height: 28px;
  }

  select {
    cursor: pointer;
  }
</style>
