<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import type { DocsCommandRegistry } from '@gladoffice/docs-core/commands'
  import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
  import { documentFileItems } from '../renderer/document-commands'

  let {
    commands,
    lang,
    canSave,
    onOpen,
    onSave,
    onSaveAs,
    onError,
  }: {
    commands?: DocsCommandRegistry
    lang: Lang
    canSave: boolean
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    onError: (error: unknown) => void
  } = $props()
  let extraItems = $state<ReturnType<typeof documentFileItems>>([])
  $effect(() => {
    setModuleLang(lang)
    extraItems = (commands ? documentFileItems(commands) : []).map((item, index) => ({
      ...item,
      disabled: item.disabled || (!canSave && index < 2),
      onSelect: () =>
        item.onSelect().catch((error) => {
          onError(error)
          return false
        }),
    }))
  })
</script>

<FileMenu {lang} {canSave} canSaveAs={canSave} {onOpen} {onSave} {onSaveAs} {extraItems} />
