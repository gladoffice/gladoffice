<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Code & Text's Keyboard shortcuts list: the shared list (docs/spec/editors.md, Keyboard
     shortcuts button) with the rows of shortcut-rows.ts, loaded when first opened. -->
<script lang="ts">
  import { normalizeLang } from '@gladoffice/i18n'
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import { tableGroups } from '@gladoffice/ui/shortcut-table'
  import { CODE_SHORTCUT_ROWS, rowLabel } from './shortcut-rows'
  // a type import only: the shared shortcut-table chunk (Audio's list too) importing ./strings
  // would cut Code's strings out of its first-open index chunk (build 35, Code 1653 ms of 1650)
  import type { CodeStrings } from './strings'

  let { lang, strings, onClose }: { lang: string; strings: CodeStrings; onClose: () => void } =
    $props()

  const groups = $derived(
    tableGroups(CODE_SHORTCUT_ROWS, (key) => rowLabel(strings, key), normalizeLang(lang)),
  )
</script>

<ShortcutsDialog title={strings.shortcuts} closeLabel={strings.searchClose} {groups} {onClose} />
