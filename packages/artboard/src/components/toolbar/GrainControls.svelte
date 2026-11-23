<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import { GRAIN_SIZE, type Grain } from '../../textures/grain'
  import Segmented from '../ui/Segmented.svelte'
  import SliderRow from './SliderRow.svelte'

  /**
   * Texture: film grain or halftone dots over a picture or the page (design-styles.md, Grain
   * and halftone). `onChange(undefined)` removes it; `transient` while a slider is dragged.
   */
  let {
    grain,
    command,
    onChange,
  }: {
    grain: Grain | undefined
    /** the coverage id's prefix (docs/testing/coverage.md) */
    command: string
    onChange: (grain: Grain | undefined, transient?: boolean) => void
  } = $props()

  type Kind = Grain['kind'] | 'none'
  const choose = (kind: Kind) =>
    onChange(
      kind === 'none'
        ? undefined
        : { kind, amount: grain?.amount ?? 0.3, size: GRAIN_SIZE[kind][2] },
    )
</script>

<div class="grain-controls" data-grain-controls>
  <span class="caption">{t('Texture')}</span>
  <Segmented
    options={[
      { value: 'none', label: t('None'), command: `${command}.None` },
      { value: 'film', label: t('Film grain'), command: `${command}.Film` },
      { value: 'halftone', label: t('Halftone'), command: `${command}.Halftone` },
    ]}
    value={(grain?.kind ?? 'none') as Kind}
    onChange={choose}
  />
  {#if grain}
    <SliderRow
      label={t('Amount')}
      command="{command}.Amount"
      display="{Math.round(grain.amount * 100)}%"
      value={Math.round(grain.amount * 100)}
      min={1}
      max={100}
      onChange={(v) => onChange({ ...grain, amount: v / 100 }, true)}
    />
    <SliderRow
      label={t('Size')}
      command="{command}.Size"
      display="{grain.size}px"
      value={grain.size}
      min={GRAIN_SIZE[grain.kind][0]}
      max={GRAIN_SIZE[grain.kind][1]}
      step={grain.kind === 'film' ? 0.5 : 1}
      onChange={(v) => onChange({ ...grain, size: v }, true)}
    />
  {/if}
</div>

<style>
  .grain-controls {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .caption {
    display: block;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-500);
  }
</style>
