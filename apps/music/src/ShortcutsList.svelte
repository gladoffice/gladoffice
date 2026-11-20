<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Keyboard shortcuts list (docs/spec/music/editor.md, Keyboard): the shared list
     (docs/spec/editors.md, Keyboard shortcuts button), loaded when first opened. -->
<script lang="ts">
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import { shortcutRows } from './shortcut-rows'

  let {
    title,
    closeLabel,
    summary,
    onClose,
  }: {
    title: string
    closeLabel: string
    /** the translated `keyboardShortcuts` summary */
    summary: string
    onClose: () => void
  } = $props()

  /** the rows in the list's two columns, as the other editors' groups fill them */
  const groups = $derived.by(() => {
    const rows = shortcutRows(summary)
    const half = Math.ceil(rows.length / 2)
    return [{ rows: rows.slice(0, half) }, { rows: rows.slice(half) }]
  })
</script>

<ShortcutsDialog {title} {closeLabel} {groups} {onClose} />
