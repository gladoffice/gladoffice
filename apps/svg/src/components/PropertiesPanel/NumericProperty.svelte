<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'

  import { nextMergeKey } from './fields'
  import type { KeyframeControl } from './fields'
  import KeyframeButton from './KeyframeButton.svelte'
  const editor = getEditor()
  const { t } = editor

  let {
    label,
    value,
    onChange,
    step = 1,
    min,
    max,
    suffix,
    fieldKey,
    keyframe,
    disabled,
  }: {
    label: string
    value: number | ''
    onChange(value: number, mergeKey: string): void
    step?: number
    min?: number
    max?: number
    suffix?: string
    fieldKey: string
    keyframe?: KeyframeControl
    disabled?: boolean
  } = $props()

  let mergeKey = ''
</script>

<!-- the number field is the shared form control: no spin buttons (shell.md, UI consistency) -->
<div
  class={[
    'property-field',
    'gladoffice-form',
    keyframe && 'is-animatable',
    keyframe?.animated && 'is-animated',
  ]}
>
  <span>{label}</span>
  <span class="property-input-wrap"
    ><input
      aria-label={label}
      type="number"
      inputmode="decimal"
      {value}
      {min}
      {max}
      {step}
      {disabled}
      placeholder={value === '' && !disabled ? t('props.mixed') : undefined}
      onfocus={() => {
        mergeKey = nextMergeKey(fieldKey)
      }}
      oninput={(event) => {
        if (event.currentTarget.value === '') return
        const nextValue = Number(event.currentTarget.value)
        if (!Number.isFinite(nextValue)) return
        if (!mergeKey) mergeKey = nextMergeKey(fieldKey)
        onChange(nextValue, mergeKey)
      }}
    />{#if suffix}<span class="property-suffix">{suffix}</span>{/if}</span
  >
  {#if keyframe}<KeyframeButton {...keyframe} />{/if}
</div>
