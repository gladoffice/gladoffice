<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  The one number field of Properties and the colour picker (docs/spec/svg-editor.md,
  Several layers selected): typing changes nothing in the document; leaving the field, a press
  outside it (before the canvas selects what is pressed) or Enter sends the number as one undo step (`onChange`, then `onCommit` for a tidy-up in
  the same step). Text that is empty or not a number sends nothing and shows the value again.
  The unit is written at the field's end; a value typed with another unit (`2mm`) converts
  with the shared parser, loaded when a field first takes the focus (docs/spec/shell.md, Units
  inside number fields). Only such a value, left before the parser is there, waits for it in the
  field, and is dropped like any typed text when the document or the selection changes first.
-->
<script module lang="ts">
  import type { parseUnitValue } from '@gladoffice/ui/units'

  /** the shared unit parser once loaded; SVG's offline copy keeps it (svgOnUse) */
  let parse: typeof parseUnitValue | undefined
  let loading: Promise<void> | undefined
  const loadParser = () =>
    (loading ??= import('@gladoffice/ui/units').then(
      (units) => void (parse = units.parseUnitValue),
      () => void (loading = undefined),
    ))
</script>

<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import { isComposing } from '@gladoffice/ui/composing'
  import { markTyped } from '@gladoffice/ui/popover-dismiss'
  import type { Unit } from '@gladoffice/ui/units'
  import type { BoneId, NodeId } from '../model/types'
  import { getEditor } from '../store/editor.svelte'
  import { nextMergeKey } from './PropertiesPanel/fields'

  let {
    value,
    fieldKey,
    onChange,
    onCommit,
    unit = '',
    showUnit = true,
    step = 1,
    min,
    max,
    ...attributes
  }: {
    value: number | ''
    /** names the undo steps of this field */
    fieldKey: string
    onChange(value: number, mergeKey: string): void
    /** the typing is done (the field is left, or Enter): a tidy-up that must not run per key */
    onCommit?(mergeKey: string): void
    /** the field's unit, written inside it; '' takes a bare number only */
    unit?: Unit | ''
    /** false for a px-only canvas's X, Y, W and H: the unit converts but is not written */
    showUnit?: boolean
    step?: number
    min?: number
    max?: number
  } & Omit<
    HTMLInputAttributes,
    | 'value'
    | 'type'
    | 'onfocus'
    | 'onblur'
    | 'onkeydown'
    | 'oninput'
    | 'onchange'
    | 'step'
    | 'min'
    | 'max'
  > = $props()

  const uid = $props.id()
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

  function begin() {
    if (typed === null)
      typedAt = {
        revision: editor.document.revision,
        ids: editor.selection.selectedIds,
        bone: editor.selection.selectedBoneId,
      }
  }

  /** typed text as a number in the field's unit (`12pt` once the parser is there); else null */
  function read(text: string): number | null {
    const plain = Number(text)
    return Number.isFinite(plain) ? plain : (parse?.(text, unit) ?? null)
  }

  function commit() {
    const text = typed
    if (!parse && text?.trim() && !Number.isFinite(Number(text))) {
      void loadParser().then(() => {
        if (typed !== text) return
        if (parse) commit()
        else typed = null
      })
      return
    }
    typed = null
    const current =
      typedAt?.revision === editor.document.revision &&
      typedAt.ids === editor.selection.selectedIds &&
      typedAt.bone === editor.selection.selectedBoneId
    if (!current || text === null || text.trim() === '') return
    const number = read(text)
    if (number === null) return
    // one undo step per commit, also in a field still focused after Enter
    const key = nextMergeKey(fieldKey)
    onChange(number, key)
    onCommit?.(key)
  }

  /** ArrowUp and ArrowDown step the shown value, as a number field's own arrows did */
  function stepBy(direction: 1 | -1) {
    const base = typed === null ? Number(value) : read(typed)
    if (base === null || !Number.isFinite(base)) return
    const next = Number((base + direction * step).toFixed(6))
    begin()
    typed = String(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next)))
  }
</script>

<span class="property-input-wrap"
  ><input
    {...attributes}
    type="text"
    role="spinbutton"
    inputmode="decimal"
    autocomplete="off"
    aria-valuenow={value === '' ? undefined : value}
    aria-valuemin={min}
    aria-valuemax={max}
    aria-describedby={unit && showUnit ? uid : undefined}
    value={typed ?? value}
    onfocus={loadParser}
    onblur={commit}
    onkeydown={(event) => {
      if (isComposing(event)) return
      if (event.key === 'Enter') commit()
      else if (event.key === 'Escape' && typed !== null) {
        event.preventDefault()
        event.stopPropagation()
        typed = null
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault()
        markTyped(event.currentTarget)
        stepBy(event.key === 'ArrowUp' ? 1 : -1)
      }
    }}
    oninput={(event) => {
      begin()
      markTyped(event.currentTarget)
      typed = event.currentTarget.value
    }}
  />{#if unit && showUnit}<span class="property-suffix" id={uid} aria-hidden="true">{unit}</span
    >{/if}</span
>
