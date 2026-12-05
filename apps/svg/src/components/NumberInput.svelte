<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  The one number field of Properties and the colour picker (docs/spec/svg-editor.md,
  Several layers selected): typing changes nothing in the document; leaving the field or
  Enter sends the number as one undo step (`onChange`, then `onCommit` for a tidy-up in
  the same step). Text that is empty or not a number sends nothing and shows the value again.
-->
<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import type { BoneId, NodeId } from '../model/types'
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
  // What is typed is for the document and the selection as they are: any change to either
  // (an AI edit, an undo or redo, another file, a layer selected by a shortcut or the AI)
  // drops it, and the field shows the value again. The field's own commit changes the
  // document too, once the text is already sent.
  $effect.pre(() => {
    void editor.document.revision
    void editor.selection.selectedIds
    void editor.selection.selectedBoneId
    typed = null
  })
  /**
   * The document's revision and the selection when the typing started: a commit that runs
   * before the reset above (Chromium blurs a field as a redo or a new selection removes its
   * panel) still sends nothing.
   */
  let typedAt: { revision: number; ids: NodeId[]; bone: BoneId | null } | null = null

  function commit() {
    const text = typed
    typed = null
    const number = Number(text)
    const current =
      typedAt?.revision === editor.document.revision &&
      typedAt.ids === editor.selection.selectedIds &&
      typedAt.bone === editor.selection.selectedBoneId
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
    if (typed === null)
      typedAt = {
        revision: editor.document.revision,
        ids: editor.selection.selectedIds,
        bone: editor.selection.selectedBoneId,
      }
    typed = event.currentTarget.value
  }}
/>
