<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Subtitle editor's Keyboard shortcuts list: the shared list with the rows of
     shortcut-rows.ts, loaded when first opened. -->
<script lang="ts">
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import { tableGroups } from '@gladoffice/ui/shortcut-table'
  import type { SubtitleController } from './controller.svelte'
  import { uiLang } from './i18n'
  import { SUBTITLE_SHORTCUT_ROWS } from './shortcut-rows'

  let { controller, onClose }: { controller: SubtitleController; onClose: () => void } = $props()

  const groups = $derived(
    tableGroups(SUBTITLE_SHORTCUT_ROWS, (key) => controller.t(key), uiLang(controller.lang)),
  )
</script>

<ShortcutsDialog
  title={controller.t('shortcuts')}
  closeLabel={controller.t('close')}
  {groups}
  {onClose}
/>
