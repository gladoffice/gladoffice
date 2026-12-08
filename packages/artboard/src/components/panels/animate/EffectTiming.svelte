<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Play } from 'lucide'
  import { animationKind } from '../../../animation/effects'
  import type { CatalogueRow } from '../../../animation/catalogue'
  import { turnRow, TURN_DEFAULTS } from '../../../animation/catalogue-turn'
  import { isTurn, turnValues } from '../../../animation/turn3d'
  import type { ParamValue } from '../../../animation/registry'
  import { t } from '../../../i18n'
  import type { EffectSound, ElementAnimation } from '../../../types'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import NumberField from '../../ui/NumberField.svelte'
  import SoundPicker from '../SoundPicker.svelte'

  /**
   * The edited effect's duration and delay, its sound, its parameters and Preview, in the
   * Animate panel (docs/spec/editors.md, Animate panel).
   */
  let {
    anim,
    row,
    sounds,
    motion,
    onPatch,
    onSound,
    onParam,
    onPreview,
  }: {
    anim: ElementAnimation
    row: CatalogueRow | undefined
    /** sounds are offered (presentations); a set sound stays editable anyway */
    sounds: boolean
    /** the panel's lazy chunk: the picker and the parameters */
    motion: Promise<typeof import('../motion')>
    onPatch: (p: Partial<ElementAnimation>) => void
    onSound: (sound: EffectSound | undefined) => void
    onParam: (key: string, value: ParamValue | undefined) => void
    onPreview: () => void
  } = $props()

  const turn = $derived(
    anim.effect === 'keyframes' && isTurn(anim.params?.kf) ? turnValues(anim.params) : undefined,
  )
  const paramRow = $derived(turn && row ? turnRow(row, turn.hinge) : row)
</script>

<div class="timing">
  {#if animationKind(anim.effect) !== 'media'}
    <NumberField
      width={48}
      label={t('Duration')}
      command="panel.animate.effect.Duration"
      suffix="ms"
      min={1}
      max={20000}
      step={100}
      value={anim.duration}
      onCommit={(duration) => onPatch({ duration })}
    />
  {/if}
  <NumberField
    width={48}
    label={t('Delay')}
    command="panel.animate.effect.Delay"
    suffix="ms"
    min={0}
    max={10000}
    step={100}
    value={anim.delay}
    onCommit={(delay) => onPatch({ delay })}
  />
</div>
{#if (anim.trigger === 'auto' || anim.trigger === 'click') && (sounds || anim.sound)}
  <SoundPicker value={anim.sound} onChange={onSound} command="panel.animate.effect" />
{/if}
{#if paramRow?.params?.length}
  {#await motion then m}
    <m.MotionParams
      command="panel.animate.effect"
      row={paramRow}
      params={turn ?? anim.params}
      defaults={turn ? TURN_DEFAULTS : undefined}
      split={anim.split}
      onChange={onParam}
    />
  {/await}
{/if}
<button type="button" onclick={onPreview} data-command="panel.animate.Preview" class="preview">
  <Icon icon={Play} size={13} />
  {t('Preview')}
</button>

<style>
  .timing {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .preview {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-weight: 600;
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .preview:hover {
      background-color: var(--color-ink-200);
    }
  }
</style>
