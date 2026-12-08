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
    suffix = 'px',
    showUnit = true,
    fieldKey,
    keyframe,
    disabled,
    title,
  }: {
    label: string
    value: number | ''
    onChange(value: number, mergeKey: string): void
    /** the typing is done (the field is left, or Enter): a tidy-up that must not run per key */
    onCommit?(mergeKey: string): void
    step?: number
    min?: number
    max?: number
    /** the unit inside the field, px unless another (docs/spec/shell.md, Units inside number
     *  fields) */
    suffix?: Unit | ''
    /** false: the unit converts typed values but is not written (a px canvas's X, Y, W, H) */
    showUnit?: boolean
    fieldKey: string
    keyframe?: KeyframeControl
    disabled?: boolean
    title?: string
  } = $props()
</script>

<!-- the number field is the shared form control: no spin buttons (shell.md, UI consistency) -->
<div
  class={[
    'property-field',
    'gladoffice-form',
    keyframe && 'is-animatable',
    keyframe?.animated && 'is-animated',
  ]}
  {title}
>
  <span>{label}</span>
  <NumberInput
    aria-label={label}
    {value}
    {fieldKey}
    {onChange}
    {onCommit}
    {min}
    {max}
    {step}
    {disabled}
    unit={suffix}
    {showUnit}
    placeholder={value === '' && !disabled ? t('props.mixed') : undefined}
  />
  {#if keyframe}<KeyframeButton {...keyframe} />{/if}
</div>
