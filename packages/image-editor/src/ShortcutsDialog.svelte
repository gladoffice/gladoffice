<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import './late/words'
  import { platformShortcuts } from '@gladoffice/i18n'
  import { COMMAND_SEARCH_KEYS } from '@gladoffice/ui/command-search/button'
  import { REGION_KEYS, STATUS_BAR_KEYS } from '@gladoffice/ui/region-keys'
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import type { Lang } from '@gladoffice/i18n'
  import type { Key } from './i18n'
  import { SECTIONS, shownKeys } from './key-sections'
  import type { KeyRow } from './keys'
  import { lateText } from './late/strings.svelte'

  /**
   * The Keyboard shortcuts list (docs/spec/image-editor.md, Keyboard): every row of the
   * key table the editor's key handler reads, by section, in the shared list
   * (docs/spec/editors.md, Keyboard shortcuts button), and the quick-access group's Search
   * commands (docs/spec/command-search.md, Keys) and the shell's F6 after this list's own row
   * in View. Loaded when first opened.
   */
  let {
    rows,
    t,
    code = 'en',
    mac,
    lang,
    onClose,
  }: {
    rows: readonly KeyRow[]
    t: (key: Key) => string
    /** the UI language, for the late dictionary's words */
    code?: string
    /** shows ⌘ and ⌥ for Ctrl and Alt */
    mac: boolean
    /** the UI language, for its key names off the Mac */
    lang?: Lang
    onClose: () => void
  } = $props()

  const label = (row: KeyRow) =>
    typeof row.label === 'string' ? t(row.label) : row.label.map(t).join(', ')
  const groups = $derived(
    SECTIONS.map((section) => ({
      title: t(section.name),
      rows: rows
        .filter((row) => row.section === section.id)
        .flatMap((row) => [
          {
            id: row.id,
            label: label(row),
            keys: row.showText ? [t(row.showText)] : shownKeys(row, mac, lang),
          },
          // the search is quick access's, so its key is not in the editor's key table
          ...(row.id === 'shortcuts'
            ? [
                {
                  id: 'searchCommands',
                  label: lateText(code, 'searchCommands'),
                  keys: [platformShortcuts(COMMAND_SEARCH_KEYS, lang, mac)],
                },
                // F6, the shell's (docs/spec/accessibility.md, No trap)
                {
                  id: 'regions',
                  label: lateText(code, 'regions'),
                  keys: REGION_KEYS.map((keys) => platformShortcuts(keys, lang, mac)),
                },
                {
                  id: 'statusBar',
                  label: lateText(code, 'statusBar'),
                  keys: STATUS_BAR_KEYS.map((keys) => platformShortcuts(keys, lang, mac)),
                },
              ]
            : []),
        ]),
    })).filter((section) => section.rows.length),
  )
</script>

<ShortcutsDialog title={t('shortcuts')} closeLabel={t('close')} {groups} {onClose} />
