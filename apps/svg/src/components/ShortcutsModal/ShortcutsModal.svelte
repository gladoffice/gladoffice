<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { normalizeLang } from '@gladoffice/i18n'
  import '../../i18n/en-late'
  import { getEditor } from '../../store/editor.svelte'
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import { shortcutGroups } from './groups'
  const editor = getEditor()
  const { t } = editor

  let { onClose }: { onClose(): void } = $props()
</script>

<!-- the shared list (docs/spec/editors.md, Keyboard shortcuts button); its groups are
     ./groups.ts, which the command search and Help's keyboard page read too -->
<ShortcutsDialog
  title={t('shortcuts.title')}
  closeLabel={t('shortcuts.close')}
  groups={shortcutGroups((key) => t(key), normalizeLang(editor.locale))}
  {onClose}
/>
