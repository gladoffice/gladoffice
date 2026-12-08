<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Code & Text's Keyboard shortcuts list: the shared list (docs/spec/editors.md, Keyboard
     shortcuts button) with the rows of shortcut-rows.ts, loaded when first opened. -->
<script lang="ts">
  import { normalizeLang } from '@gladoffice/i18n'
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import { tableGroups } from '@gladoffice/ui/shortcut-table'
  import { CODE_SHORTCUT_ROWS } from './shortcut-rows'
  import { translate, type CodeStrings } from './strings'

  let { lang, strings, onClose }: { lang: string; strings: CodeStrings; onClose: () => void } =
    $props()

  const groups = $derived(
    tableGroups(CODE_SHORTCUT_ROWS, (key) => translate(strings, key), normalizeLang(lang)),
  )
</script>

<ShortcutsDialog
  title={translate(strings, 'shortcuts')}
  closeLabel={translate(strings, 'searchClose')}
  {groups}
  {onClose}
/>
