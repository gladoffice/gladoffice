<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts">
  import { t, tLiteral } from '../../i18n'
  import { resolveKind } from '../../export/html/kind'
  import { editor } from '../../store/editorStore.svelte'
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import { ui } from '../uiState.svelte'
  import { shortcutGroups } from './shortcut-groups'

  const groups = $derived(shortcutGroups(resolveKind(editor.doc)))
</script>

{#if ui.dialog === 'shortcuts'}
  <ShortcutsDialog
    title={t('Keyboard shortcuts')}
    closeLabel={t('Close')}
    groups={groups.map((g) => ({
      title: t(g.title),
      rows: g.rows.map(([keys, label]) => ({ label: t(label), keys: [t(keys)] })),
    }))}
    note={tLiteral('On a Mac, use ⌘ for Ctrl and ⌥ for Alt.')}
    onClose={() => (ui.dialog = null)}
  />
{/if}
