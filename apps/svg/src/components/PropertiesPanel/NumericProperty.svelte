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
    onCommit,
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
    /** the typing is done (the field is left, or Enter): a tidy-up that must not run per key */
    onCommit?(mergeKey: string): void
    step?: number
    min?: number
    max?: number
    suffix?: string
    fieldKey: string
    keyframe?: KeyframeControl
    disabled?: boolean
  } = $props()

  let mergeKey = ''
  /**
   * What the user typed, shown until the field is left: the model may read the value back
   * differently (an angle of 3 equal to the other one makes the ellipse whole, shown as
   * 360), and the next key must add to what was typed, not to that.
   */
  let typed = $state<string | null>(null)

  function commit() {
    if (typed !== null && mergeKey) onCommit?.(mergeKey)
    typed = null
    // the next edit, in a field still focused after Enter, is an undo step of its own
    mergeKey = nextMergeKey(fieldKey)
  }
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
      value={typed ?? value}
      {min}
      {max}
      {step}
      {disabled}
      placeholder={value === '' && !disabled ? t('props.mixed') : undefined}
      onfocus={() => {
        mergeKey = nextMergeKey(fieldKey)
      }}
      onblur={commit}
      onkeydown={(event) => {
        if (event.key === 'Enter') commit()
      }}
      oninput={(event) => {
        typed = event.currentTarget.value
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
