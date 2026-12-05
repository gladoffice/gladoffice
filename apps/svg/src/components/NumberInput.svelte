<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  The one number field of Properties and the colour picker (docs/spec/svg-editor.md,
  Several layers selected): typing changes nothing in the document; leaving the field or
  Enter sends the number as one undo step (`onChange`, then `onCommit` for a tidy-up in
  the same step). Text that is empty or not a number sends nothing and shows the value again.
-->
<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import type { Project } from '../model/types'
  import { getEditor } from '../store/editor.svelte'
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
   * The document as it was when the typing started: the text is for it alone. Any other
   * change since (an AI edit, an undo, an import, another file) discards it unsent.
   */
  let draftOf: Project | null = null

  function commit() {
    const text = typed
    const current = draftOf === editor.document.project
    typed = null
    draftOf = null
    const number = Number(text)
    if (current && text !== null && text.trim() !== '' && Number.isFinite(number)) {
      // one undo step per commit, also in a field still focused after Enter
      const key = nextMergeKey(fieldKey)
      onChange(number, key)
      onCommit?.(key)
    }
  }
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
    if (typed === null) draftOf = editor.document.project
    typed = event.currentTarget.value
  }}
/>
