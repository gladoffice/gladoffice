<script lang="ts">
  import { t } from '../../i18n'
  import { modeState } from '../../store/reactive.svelte'
  import type { KeyframeControl } from './fields'

  let { active, animated, disabled, property, onSet }: KeyframeControl = $props()

  const propertyLabel = $derived(t(`timeline.property.${property}`))
</script>

<!-- Design mode keeps the animated tint on the field but drops the diamonds. -->
{#if modeState.current.mode !== 'design'}
  <button
    class={['keyframe-toggle', active ? 'is-on' : animated ? 'is-animated' : 'is-off']}
    type="button"
    {disabled}
    aria-label={t('props.setKeyframe', { property: propertyLabel })}
    aria-pressed={active}
    title={disabled ? t('props.solidPaintRequired') : t('props.setKeyframeAtTime', { property: propertyLabel })}
    onclick={onSet}
  >
    <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <polygon points="5,.5 9.5,5 5,9.5 .5,5" />
    </svg>
  </button>
{/if}
