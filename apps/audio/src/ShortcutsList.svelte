<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Audio editor's Keyboard shortcuts list: the shared list (docs/spec/editors.md, Keyboard
     shortcuts button) with the rows of shortcut-rows.ts, loaded when first opened. -->
<script lang="ts">
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import { tableGroups } from '@gladoffice/ui/shortcut-table'
  import type { AudioController } from './controller.svelte'
  import { uiLang } from './i18n'
  import { AUDIO_SHORTCUT_ROWS } from './shortcut-rows'

  let { controller, onClose }: { controller: AudioController; onClose: () => void } = $props()

  const groups = $derived(
    tableGroups(AUDIO_SHORTCUT_ROWS, (key) => controller.t(key), uiLang(controller.lang)),
  )
</script>

<ShortcutsDialog
  title={controller.t('shortcuts')}
  closeLabel={controller.t('close')}
  {groups}
  {onClose}
/>
