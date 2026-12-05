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
  import { getEditor } from '../store/editor.svelte'
  import type { SelectionSnapshot } from '../store/editor.svelte'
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
  const editor = getEditor()
  /**
   * The layers or bone selected when the typing started: the number goes to them, not to a
   * selection made since with no blur (a shortcut, the agent), and nowhere if they are gone or another document is open.
   */
  let target: SelectionSnapshot | null = null

  function commit() {
    const text = typed
    const aim = target
    typed = null
    target = null
    const number = Number(text)
    if (aim === null || text === null || text.trim() === '' || !Number.isFinite(number)) return
    editor.selection.withSnapshot(editor.document, aim, () => {
      // one undo step per commit, also in a field still focused after Enter
      const key = nextMergeKey(fieldKey)
      onChange(number, key)
      onCommit?.(key)
    })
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
    if (typed === null) target = editor.selection.snapshot(editor.document)
    typed = event.currentTarget.value
  }}
/>
