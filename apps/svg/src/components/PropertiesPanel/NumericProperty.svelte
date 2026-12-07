<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Unit } from '@gladoffice/ui/units'
  import { getEditor } from '../../store/editor.svelte'

  import NumberInput from '../NumberInput.svelte'
  import type { KeyframeControl } from './fields'
  import KeyframeButton from './KeyframeButton.svelte'
  const editor = getEditor()
  const { t } = editor

  let {
    label,
    value,
    onChange,
    onCommit,
    step = 1,
    min,
    max,
    unit = 'px',
    fieldKey,
    keyframe,
    disabled,
  }: {
    label: string
    value: number | ''
    onChange(value: number, mergeKey: string): void
    /** the typing is done (the field is left, or Enter): a tidy-up that must not run per key */
    onCommit?(mergeKey: string): void
    step?: number
    min?: number
    max?: number
    /** shown inside the field; a typed value with another unit converts to it */
    unit?: Unit
    fieldKey: string
    keyframe?: KeyframeControl
    disabled?: boolean
  } = $props()
</script>

<!-- the number field is the shared form control, its unit inside (shell.md, UI consistency) -->
<div
  class={[
    'property-field',
    'gladoffice-form',
    keyframe && 'is-animatable',
    keyframe?.animated && 'is-animated',
  ]}
>
  <span>{label}</span>
  <NumberInput
    aria-label={label}
    {value}
    {fieldKey}
    {onChange}
    {onCommit}
    {unit}
    {min}
    {max}
    {step}
    {disabled}
    placeholder={value === '' && !disabled ? t('props.mixed') : undefined}
  />
  {#if keyframe}<KeyframeButton {...keyframe} />{/if}
</div>
