<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Keyboard shortcuts list (docs/spec/music/editor.md, Keyboard): the shared list
     (docs/spec/editors.md, Keyboard shortcuts button), loaded when first opened. -->
<script lang="ts">
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import { isLang, platformShortcuts } from '@gladoffice/i18n'
  import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'
  import { REGION_KEYS, STATUS_BAR_KEYS } from '@gladoffice/ui/region-keys'
  import { lateText } from './late/strings.svelte'
  import { shortcutRows } from './shortcut-rows'

  let {
    title,
    closeLabel,
    summary,
    search,
    lang,
    onClose,
  }: {
    title: string
    closeLabel: string
    /** the translated `keyboardShortcuts` summary */
    summary: string
    /** the Search commands row's label (docs/spec/command-search.md, Keys) */
    search: string
    lang: string
    onClose: () => void
  } = $props()

  /** the rows in the list's two columns, as the other editors' groups fill them */
  const groups = $derived.by(() => {
    const code = isLang(lang) ? lang : 'en'
    const rows = [
      ...shortcutRows(summary),
      { label: search, keys: [platformShortcuts(COMMAND_SEARCH_KEYS, code)] },
      // F6, the shell's (docs/spec/accessibility.md, No trap)
      {
        id: 'regions',
        label: lateText(lang, 'regions'),
        keys: REGION_KEYS.map((keys) => platformShortcuts(keys, code)),
      },
      {
        id: 'statusBar',
        label: lateText(lang, 'statusBar'),
        keys: STATUS_BAR_KEYS.map((keys) => platformShortcuts(keys, code)),
      },
    ]
    const half = Math.ceil(rows.length / 2)
    return [{ rows: rows.slice(0, half) }, { rows: rows.slice(half) }]
  })
</script>

<ShortcutsDialog {title} {closeLabel} {groups} {onClose} />
