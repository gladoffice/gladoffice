<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { parseUnitValue, type Unit } from '@gladoffice/ui/units'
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
    unit = 'px',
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
    /** shown inside the field; a typed value with another unit converts to it */
    unit?: Unit
    fieldKey: string
    keyframe?: KeyframeControl
    disabled?: boolean
  } = $props()

  let mergeKey = ''

  function change(next: number): void {
    if (!mergeKey) mergeKey = nextMergeKey(fieldKey)
    onChange(next, mergeKey)
  }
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
  <UnitBox {unit} class="property-input-wrap"
    >{#snippet children(unitId)}<input
        aria-label={label}
        aria-describedby={unitId}
        type="text"
        inputmode="decimal"
        autocomplete="off"
        {value}
        {disabled}
        placeholder={value === '' && !disabled ? t('props.mixed') : undefined}
        onfocus={() => {
          mergeKey = nextMergeKey(fieldKey)
        }}
        oninput={(event) => {
          const next = parseUnitValue(event.currentTarget.value, unit)
          if (next !== null) change(next)
        }}
        onkeydown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          const base = parseUnitValue(event.currentTarget.value, unit) ?? (value === '' ? 0 : value)
          const stepped = Number((base + (event.key === 'ArrowUp' ? step : -step)).toFixed(6))
          change(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, stepped)))
        }}
        onblur={(event) => {
          // a half-typed value shows the value again
          event.currentTarget.value = String(value)
        }}
      />{/snippet}</UnitBox
  >
  {#if keyframe}<KeyframeButton {...keyframe} />{/if}
</div>
