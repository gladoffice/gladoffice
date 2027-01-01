<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { ChevronDown, ChevronRight } from 'lucide'
  import {
    LAYER_ORDER,
    RANGES,
    SUN_LAYERS,
    type LayerKind,
    type LivingLayer,
    type LivingPhoto,
    type WaterMode,
  } from '@gladoffice/living-photo'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { t } from '../../../i18n'
  import SliderRow from '../../toolbar/SliderRow.svelte'
  import Segmented from '../../ui/Segmented.svelte'
  import { setLayerValue, toggleLayer } from './edit'
  import { session, type BrushChannel } from './session.svelte'

  /**
   * The Effects rows (docs/spec/living-photo.md, 4.2): one per layer kind, an on/off box and
   * a disclosure for its sliders. A slider's drag is one undo step (GestureSlider holds the
   * gesture). Glow and rays need the sun.
   */
  let { id, living }: { id: string; living: LivingPhoto } = $props()

  const NAMES: Record<LayerKind, string> = {
    water: 'Water',
    clouds: 'Clouds',
    glow: 'Glow',
    rays: 'Rays',
    sparkle: 'Sparkle',
    fog: 'Fog',
    depth: 'Depth',
    push: 'Push|Living Photo layer',
    grade: 'Grade',
  }
  type Slider = { key: string; label: string; min: number; max: number; step: number }
  const amount: Slider = { key: 'amount', label: 'Strength', min: 0, max: 1, step: 0.01 }
  const speed: Slider = {
    key: 'speed',
    label: 'Speed',
    min: RANGES.speed[0],
    max: RANGES.speed[1],
    step: 0.25,
  }
  const SLIDERS: Record<LayerKind, Slider[]> = {
    water: [
      amount,
      speed,
      { key: 'scale', label: 'Scale', min: RANGES.scale[0], max: RANGES.scale[1], step: 0.05 },
    ],
    clouds: [amount, speed, { key: 'drift', label: 'Drift', min: 0, max: 1, step: 0.01 }],
    glow: [amount],
    rays: [amount],
    sparkle: [amount, { key: 'count', label: 'Count', min: 0, max: RANGES.count[1], step: 50 }],
    fog: [amount],
    depth: [amount],
    push: [amount],
    grade: [
      { key: 'vignette', label: 'Vignette', min: 0, max: 1, step: 0.01 },
      { key: 'grain', label: 'Grain', min: 0, max: 1, step: 0.01 },
    ],
  }
  const ANGLE: Slider = { key: 'angle', label: 'Angle', min: 0, max: 360, step: 1 }
  const MODES: { value: WaterMode; label: string }[] = [
    { value: 'waves', label: 'Waves' },
    { value: 'ripples', label: 'Ripples' },
    { value: 'flow', label: 'Flow' },
  ]

  const HINTS: { value: BrushChannel; label: string }[] = [
    { value: 'near', label: 'Near|layer depth' },
    { value: 'far', label: 'Far|layer depth' },
  ]

  /** a slider's shown value: amounts in percent, speed and scale as a factor */
  function display(s: Slider, v: number): string {
    if (s.key === 'speed' || s.key === 'scale') return `×${Math.round(v * 100) / 100}`
    if (s.key === 'angle') return `${Math.round(v)}°`
    if (s.key === 'count') return String(Math.round(v))
    return `${Math.round(v * 100)}%`
  }

  let open = $state<LayerKind | null>(null)
  const layerOf = (kind: LayerKind) => living.layers.find((l) => l.kind === kind)
  const valueOf = (layer: LivingLayer, key: string) =>
    Number((layer as unknown as Record<string, number>)[key] ?? 0)
  const sunless = $derived(living.sun == null)
  // the near/far brush lives as long as its buttons show: not with Depth off, its row shut, a
  // preset or an undo that took it
  const hinting = $derived(session.channel === 'near' || session.channel === 'far')
  $effect(() => {
    if (hinting && !(open === 'depth' && layerOf('depth'))) session.putDown()
  })
</script>

<ul class="layers" data-living-layers>
  {#each LAYER_ORDER as kind (kind)}
    {@const layer = layerOf(kind)}
    {@const needsSun = sunless && SUN_LAYERS.includes(kind)}
    <li class="layer" data-living-layer={kind}>
      <div class="layer-head">
        <label class="layer-name" class:disabled={needsSun}>
          <input
            type="checkbox"
            class="check"
            checked={!!layer}
            disabled={needsSun}
            onchange={(e) => toggleLayer(id, kind, e.currentTarget.checked)}
          />
          <span>{t(NAMES[kind])}</span>
        </label>
        {#if needsSun}
          <span class="note">{t('No sun found')}</span>
          <button
            type="button"
            class="small-btn"
            data-living-place-sun
            aria-pressed={session.tool === 'sun'}
            onclick={(e) => void session.placeSun(e, id)}>{t('Place sun')}</button
          >
        {:else if layer}
          <button
            type="button"
            class="disclose"
            aria-expanded={open === kind}
            aria-label={t(NAMES[kind])}
            data-living-disclose={kind}
            onclick={() => (open = open === kind ? null : kind)}
          >
            <Icon icon={open === kind ? ChevronDown : ChevronRight} size={14} mirrors />
          </button>
        {/if}
      </div>
      {#if layer && open === kind && !needsSun}
        <div class="sliders">
          {#if layer.kind === 'water'}
            <div class="mode" data-living-water-mode>
              <Segmented
                label={t(NAMES[kind])}
                value={layer.mode}
                onChange={(mode) => setLayerValue(id, 'water', 'mode', mode)}
                options={MODES.map((m) => ({ value: m.value, label: t(m.label) }))}
              />
            </div>
          {/if}
          {#each [...SLIDERS[kind], ...(layer.kind === 'water' && layer.mode === 'flow' ? [ANGLE] : [])] as s (s.key)}
            {@const v = valueOf(layer, s.key)}
            <SliderRow
              label={t(s.label)}
              display={display(s, v)}
              value={v}
              min={s.min}
              max={s.max}
              step={s.step}
              command="living.{kind}.{s.key}"
              onChange={(n) => setLayerValue(id, kind, s.key, n)}
            />
          {/each}
          {#if kind === 'depth'}
            <Segmented
              value={session.armed}
              onChange={(channel) => session.pick(channel)}
              options={HINTS.map((h) => ({
                value: h.value,
                label: t(h.label),
                command: 'living.channel',
              }))}
            />
          {/if}
        </div>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .layers {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .layer-head {
    display: flex;
    min-height: 1.75rem;
    align-items: center;
    gap: 0.375rem;
  }

  .layer-name {
    display: flex;
    flex: 1;
    min-width: 0;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--color-ink-700);
    cursor: pointer;
  }

  .layer-name.disabled {
    color: var(--color-ink-400);
    cursor: default;
  }

  .check {
    accent-color: var(--color-brand-600);
    cursor: pointer;
  }

  .note {
    font-size: 0.6875rem;
    color: var(--color-ink-500);
  }

  .disclose {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    color: var(--color-ink-500);
    cursor: pointer;
  }

  .small-btn {
    border-radius: 0.375rem;
    border: 1px solid var(--color-ink-200);
    padding: 0.125rem 0.5rem;
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--color-ink-600);
    cursor: pointer;
  }

  .small-btn[aria-pressed='true'] {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
    color: var(--color-brand-700);
  }

  @media (hover: hover) {
    .disclose:hover,
    .small-btn:hover {
      background-color: var(--color-ink-100);
      color: var(--color-ink-700);
    }
  }

  .sliders {
    padding: 0.25rem 0 0.5rem 1.5rem;
  }

  .mode {
    margin-bottom: 0.5rem;
  }
</style>
