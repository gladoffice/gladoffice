<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  The one number field of Properties and the colour picker (docs/spec/svg-editor.md,
  Several layers selected): it shows what is typed until it is left; each focus, and each
  Enter, starts an undo step of its own (`mergeKey`); `onCommit` tidies up once the typing
  is done. A value that is empty or not a number is not sent.
-->
<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import { nextMergeKey } from './PropertiesPanel/fields'

  let {
    value,
    fieldKey,
    onChange,
    onCommit,
    ...attributes
  }: {
    value: number | ''
    /** names the undo steps of this field */
    fieldKey: string
    onChange(value: number, mergeKey: string): void
    /** the typing is done (the field is left, or Enter): a tidy-up that must not run per key */
    onCommit?(mergeKey: string): void
  } & Omit<
    HTMLInputAttributes,
    'value' | 'type' | 'onfocus' | 'onblur' | 'onkeydown' | 'oninput' | 'onchange'
  > = $props()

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

<input
  {...attributes}
  type="number"
  inputmode="decimal"
  value={typed ?? value}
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
/>
