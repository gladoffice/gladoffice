<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import ShortcutsDialog from '@gladoffice/ui/svelte/ShortcutsDialog.svelte'
  import { SHORTCUT_GROUPS, SHORTCUTS, shortcutKeys } from '../renderer/shortcuts'
  // the shared list with its filter field (docs/spec/editors.md, Keyboard shortcuts button)
  let {
    lang,
    aiAvailable = false,
    onClose,
  }: { lang: Lang; aiAvailable?: boolean; onClose(): void } = $props()
  const t = (key: StringKey) => translate(lang, key)
  const groups = $derived(
    SHORTCUT_GROUPS.map((group) => ({
      title: t(group.labelKey),
      // AI commands stay hidden until a provider is configured (editors.md)
      rows: SHORTCUTS.filter((def) => def.group === group.id && (aiAvailable || !def.ai)).map(
        (def) => ({
          id: def.id,
          label: t(def.labelKey) + (def.labelSuffix ?? ''),
          keys: [shortcutKeys(def, undefined, lang)],
        }),
      ),
    })),
  )
</script>

<ShortcutsDialog
  title={t('appScTitle')}
  closeLabel={t('appClose')}
  {groups}
  filter={{ label: t('appScFilter'), empty: t('appScNone') }}
  {onClose}
/>
