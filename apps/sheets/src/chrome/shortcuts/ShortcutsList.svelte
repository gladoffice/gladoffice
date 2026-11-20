<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Sheets Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button): the
     shared list with the rows Sheets binds, loaded when the status bar's button is first
     pressed. -->
<script lang="ts">
  import { IS_MAC, platformShortcuts, type Lang } from '@gladoffice/i18n'
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import type { SheetsKey, Translate } from '../i18n'
  import { GROUPS, sheetsShortcutRows, type ShortcutLabel } from './rows'
  import { shortcutStrings, type ShortcutStrings } from './strings'
  import { en } from './locales/en'

  let {
    lang,
    t,
    inApp,
    onClose,
  }: {
    lang: Lang
    /** the chrome's translator, for the names Sheets already has */
    t: Translate
    /** a GladOffice app hosts Sheets (its sheet keys differ from a browser tab's) */
    inApp: boolean
    onClose: () => void
  } = $props()

  let own = $state.raw<ShortcutStrings>(en)
  $effect(() => {
    const wanted = lang
    void shortcutStrings.stringsFor(wanted).then((strings) => {
      if (wanted === lang) own = strings
    })
  })
  const name = (label: ShortcutLabel | SheetsKey) =>
    label in en ? shortcutStrings.text(own, lang, label as ShortcutLabel) : t(label as SheetsKey)
  const groups = $derived.by(() => {
    const rows = sheetsShortcutRows(inApp, IS_MAC)
    return GROUPS.map((group) => ({
      title: name(group),
      rows: rows
        .filter((row) => row.group === group)
        .map((row) => ({
          id: row.id,
          label: name(row.label),
          keys: row.keys.map((keys) => platformShortcuts(keys, lang)),
        })),
    }))
  })
</script>

<ShortcutsDialog title={t('appKeyboardShortcuts')} closeLabel={t('appClose')} {groups} {onClose} />
