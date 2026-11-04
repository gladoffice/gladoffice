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
  // the command labels come from the module translator, so it follows `lang` first
  const extraItems = $derived.by(() => {
    setModuleLang(lang)
    return (commands ? documentFileItems(commands) : []).map((item) => ({
      ...item,
      disabled: item.disabled || (!canSave && item.document),
      children: item.children?.map((child) => ({
        ...child,
        disabled: child.disabled || !canSave,
        onSelect: () => child.onSelect().catch(onError),
      })),
      onSelect: () =>
        item.onSelect().catch((error) => {
          onError(error)
          return false
        }),
    }))
  })
</script>

<FileMenu {lang} {canSave} canSaveAs={canSave} {onOpen} {onSave} {onSaveAs} {extraItems} />
