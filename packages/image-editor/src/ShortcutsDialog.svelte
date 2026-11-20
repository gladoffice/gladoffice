<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import type { Key } from './i18n'
  import { SECTIONS, shownKeys, type KeyRow } from './keys'

  /**
   * The Keyboard shortcuts list (docs/spec/image-editor.md, Keyboard): every row of the
   * key table the editor's key handler reads, by section, in the shared list
   * (docs/spec/editors.md, Keyboard shortcuts button). Loaded when first opened.
   */
  let {
    rows,
    t,
    mac,
    onClose,
  }: {
    rows: readonly KeyRow[]
    t: (key: Key) => string
    /** shows ⌘ and ⌥ for Ctrl and Alt */
    mac: boolean
    onClose: () => void
  } = $props()

  const label = (row: KeyRow) =>
    typeof row.label === 'string' ? t(row.label) : row.label.map(t).join(', ')
  const groups = $derived(
    SECTIONS.map((section) => ({
      title: t(section.name),
      rows: rows
        .filter((row) => row.section === section.id)
        .map((row) => ({
          id: row.id,
          label: label(row),
          keys: row.showText ? [t(row.showText)] : shownKeys(row, mac),
        })),
    })).filter((section) => section.rows.length),
  )
</script>

<ShortcutsDialog title={t('shortcuts')} closeLabel={t('close')} {groups} {onClose} />
