<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  The one number field of Properties and the colour picker (docs/spec/svg-editor.md,
  Several layers selected): typing changes nothing in the document; leaving the field or
  Enter (or the field going away) sends the number as one undo step (`onChange`, then `onCommit` for a tidy-up in
  the same step). Text that is empty or not a number sends nothing and shows the value again.
-->
<script lang="ts">
  import { onDestroy } from 'svelte'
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

  /** What the user typed, shown and not sent until the field is left or Enter is pressed. */
  let typed = $state<string | null>(null)

  function commit() {
    const text = typed
    typed = null
    const number = Number(text)
    if (text !== null && text.trim() !== '' && Number.isFinite(number)) {
      // one undo step per commit, also in a field still focused after Enter
      const key = nextMergeKey(fieldKey)
      onChange(number, key)
      onCommit?.(key)
    }
  }

  // a field removed while focused (a popover closed by a click outside) gets no blur in
  // Firefox: what was typed is sent all the same
  onDestroy(commit)
</script>

<input
  {...attributes}
  type="number"
  inputmode="decimal"
  value={typed ?? value}
  onblur={commit}
  onkeydown={(event) => {
    if (event.key === 'Enter') commit()
  }}
  oninput={(event) => {
    typed = event.currentTarget.value
  }}
/>
