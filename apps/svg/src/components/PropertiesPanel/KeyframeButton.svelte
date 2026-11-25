<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import type { KeyframeControl } from './fields'
  const editor = getEditor()
  const { t } = editor

  let { active, animated, disabled, property, onSet }: KeyframeControl = $props()

  const propertyLabel = $derived(t(`timeline.property.${property}`))
</script>

<!-- Design mode keeps the animated tint on the field but drops the diamonds. -->
{#if editor.mode.mode !== 'design'}
  <button
    class={['keyframe-toggle', active ? 'is-on' : animated ? 'is-animated' : 'is-off']}
    type="button"
    {disabled}
    data-command={`svg.keyframe.${property}`}
    aria-label={t('props.setKeyframe', { property: propertyLabel })}
    aria-pressed={active}
    title={disabled
      ? t('props.solidPaintRequired')
      : t('props.setKeyframeAtTime', { property: propertyLabel })}
    onclick={onSet}
  >
    <svg viewBox="0 0 10 10" aria-hidden="true" focusable="false">
      <polygon points="5,.5 9.5,5 5,9.5 .5,5" />
    </svg>
  </button>
{/if}
