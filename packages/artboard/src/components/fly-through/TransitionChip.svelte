<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../i18n'
  import type { MessageKey } from '../../i18n/en'
  import { EASINGS } from '../../animation/easing-labels'
  import type { TrackStop } from '../../fly-through/track'
  import type { FlyThroughKind, FlyThroughMotion, FlyThroughStop } from '../../types-fly-through'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  /**
   * The transition chip between two markers of the ribbon (docs/spec/fly-through.md, 4.1):
   * the arriving stop's duration (and a model's motion); its panel sets the duration, the
   * ease and, for a model, the motion. Each change is one undo step (`onChange`).
   */
  let {
    stop,
    kind,
    defaults,
    left,
    onChange,
  }: {
    stop: TrackStop
    kind: FlyThroughKind
    defaults: { duration: number; ease: string }
    /** px on the ribbon, the middle between the two markers */
    left: number
    onChange: (patch: { [K in keyof FlyThroughStop]?: FlyThroughStop[K] | null }) => void
  } = $props()
  const uid = $props.id()

  const MOTIONS: { value: FlyThroughMotion; label: MessageKey }[] = [
    { value: 'straight', label: 'Straight|fly-through motion' },
    { value: 'spin', label: 'Spin 360|fly-through motion' },
    { value: 'bounce', label: 'Bounce|fly-through motion' },
    { value: 'burst', label: 'Burst and reassemble|fly-through motion' },
  ]
  /** the motion engine's easings; Linear is the id `linear` here (no ease is the default) */
  const EASES = EASINGS.map((e) => ({ ...e, id: e.id || 'linear' }))

  const seconds = $derived(Math.round(stop.duration / 100) / 10)
  const motion = $derived(stop.stop.motion ?? 'straight')
  const motionName = $derived(t(MOTIONS.find((m) => m.value === motion)!.label))
</script>

<div class="chip-at" style:left="{left}px">
  <Popover align="center" width={224}>
    {#snippet trigger(open)}
      <button
        type="button"
        class="chip"
        class:open
        data-fly-through-chip={stop.id}
        title={t('Transition to stop {n}', { n: stop.index + 1 })}
      >
        {t('{n} s', { n: seconds })}{#if kind === 'model'}&nbsp;· {motionName}{/if}
      </button>
    {/snippet}
    {#snippet children()}
      <div class="panel" data-fly-through-transition={stop.id}>
        <div class="row">
          <span>{t('Duration')}</span>
          <NumberField
            value={seconds}
            min={0.3}
            max={6}
            step={0.1}
            suffix="s"
            ariaLabel={t('Duration')}
            command="fly-through.transition.duration"
            onCommit={(v) =>
              onChange({
                duration: Math.round(v * 1000) === defaults.duration ? null : Math.round(v * 1000),
              })}
          />
        </div>
        <div class="row">
          <span id="{uid}-ease">{t('Easing')}</span>
          <Select
            class="ease"
            labelledby="{uid}-ease"
            value={stop.ease}
            data-fly-through-ease=""
            options={[
              ...EASES.map((o) => ({ value: o.id, label: t(o.label) })),
              ...(EASES.some((o) => o.id === stop.ease)
                ? []
                : [{ value: stop.ease, label: stop.ease }]),
            ]}
            onchange={(e) => {
              const ease = e.currentTarget.value
              onChange({ ease: ease === defaults.ease ? null : ease })
            }}
          />
        </div>
        {#if kind === 'model'}
          <div class="motions" role="group" aria-label={t('Motion')}>
            <Segmented
              options={MOTIONS.map((m) => ({ value: m.value, label: t(m.label) }))}
              value={motion}
              onChange={(v) => onChange({ motion: v === 'straight' ? null : v })}
            />
          </div>
        {/if}
      </div>
    {/snippet}
  </Popover>
</div>

<style>
  .chip-at {
    position: absolute;
    top: 0.25rem;
    z-index: 1;
    transform: translateX(-50%);
  }

  .chip {
    height: 1.25rem;
    white-space: nowrap;
    border: 1px solid var(--color-ink-200);
    border-radius: 999px;
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    font-size: 0.6875rem;
    color: var(--color-ink-700);
    cursor: pointer;
    font-variant-numeric: tabular-nums;
  }

  .chip:hover,
  .chip.open {
    border-color: var(--color-brand-400);
  }

  .panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.625rem;
    font-size: 0.75rem;
    color: var(--color-ink-700);
  }

  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .row :global(.ease) {
    max-width: 8.5rem;
  }

  .motions :global(.segmented) {
    flex-wrap: wrap;
  }
</style>
