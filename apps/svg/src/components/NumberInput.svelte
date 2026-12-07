<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  The one number field of Properties and the colour picker (docs/spec/svg-editor.md,
  Several layers selected): typing changes nothing in the document; leaving the field or
  Enter sends the number as one undo step (`onChange`, then `onCommit` for a tidy-up in
  the same step). Text that is empty or not a number sends nothing and shows the value again.
  With a unit, the unit is drawn inside and a typed value with another unit converts to it
  (docs/spec/shell.md, Units inside number fields).
-->
<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import { parseUnitValue, type Unit } from '@gladoffice/ui/units'
  import type { BoneId, NodeId } from '../model/types'
  import { getEditor } from '../store/editor.svelte'
  import { nextMergeKey } from './PropertiesPanel/fields'

  let {
    value,
    fieldKey,
    onChange,
    onCommit,
    unit,
    ...attributes
  }: {
    value: number | ''
    /** names the undo steps of this field */
    fieldKey: string
    onChange(value: number, mergeKey: string): void
    /** the typing is done (the field is left, or Enter): a tidy-up that must not run per key */
    onCommit?(mergeKey: string): void
    unit?: Unit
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
    const number = text === null ? null : unit ? parseUnitValue(text, unit) : Number(text)
    const current =
      typedAt?.revision === editor.document.revision &&
      typedAt.ids === editor.selection.selectedIds &&
      typedAt.bone === editor.selection.selectedBoneId
    if (current && text !== null && text.trim() !== '' && Number.isFinite(number)) {
      // one undo step per commit, also in a field still focused after Enter
      const key = nextMergeKey(fieldKey)
      onChange(number as number, key)
      onCommit?.(key)
    }
  }

  function type(text: string) {
    if (typed === null)
      typedAt = {
        revision: editor.document.revision,
        ids: editor.selection.selectedIds,
        bone: editor.selection.selectedBoneId,
      }
    typed = text
  }

  /** a text field with a unit has no spin keys of its own: ArrowUp and ArrowDown step what is shown */
  function step(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    const by = Number(attributes.step ?? 1) * (event.key === 'ArrowUp' ? 1 : -1)
    const base = parseUnitValue(event.currentTarget.value, unit ?? '') ?? (value === '' ? 0 : value)
    const min = Number(attributes.min ?? -Infinity)
    const max = Number(attributes.max ?? Infinity)
    event.preventDefault()
    type(String(Math.min(max, Math.max(min, Number((base + by).toFixed(6))))))
  }
</script>

{#snippet field(unitId: string | undefined)}
  <input
    {...attributes}
    type={unit ? 'text' : 'number'}
    inputmode="decimal"
    autocomplete={unit ? 'off' : undefined}
    aria-describedby={[attributes['aria-describedby'], unitId].filter(Boolean).join(' ') ||
      undefined}
    value={typed ?? value}
    onblur={commit}
    onkeydown={(event) => {
      if (event.key === 'Enter') commit()
      else if (unit && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) step(event)
    }}
    oninput={(event) => type(event.currentTarget.value)}
  />
{/snippet}

{#if unit}<UnitBox {unit}>{#snippet children(unitId)}{@render field(unitId)}{/snippet}</UnitBox
  >{:else}{@render field(undefined)}{/if}
