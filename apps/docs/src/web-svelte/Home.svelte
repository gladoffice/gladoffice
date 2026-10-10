<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import type { DocsCommandRegistry } from '@gladoffice/docs-core/commands'
  import { isRtlUiLang, selectionHasBidi } from '@gladoffice/docs-core/editor/direction'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import CommandBar from './CommandBar.svelte'

  let {
    editor,
    activeEditor,
    commands,
    lang,
    onError,
  }: {
    editor: Editor
    activeEditor?: Editor
    commands: DocsCommandRegistry
    lang: Lang
    onError: (error: unknown) => void
  } = $props()

  let showDirection = $state(false)
  $effect(() => {
    const current = activeEditor ?? editor
    const language = lang
    const refresh = () => {
      if (!current.isDestroyed) showDirection = isRtlUiLang(language) || selectionHasBidi(current)
    }
    refresh()
    current.on('transaction', refresh)
    return () => {
      current.off('transaction', refresh)
    }
  })

  const groups = $derived([
    {
      id: 'font',
      label: translate(lang, 'appFontDialogTitle'),
      commands: [
        'bold',
        'italic',
        'underline',
        'strike',
        'subscript',
        'superscript',
        'clear-formatting',
      ],
    },
    {
      id: 'paragraph',
      label: translate(lang, 'ribbonGroupParagraph'),
      commands: [
        'indent-decrease',
        'indent-increase',
        'show-marks',
        'align-left',
        'align-center',
        'align-right',
        'align-justify',
        ...(showDirection ? ['direction-ltr', 'direction-rtl'] : []),
      ],
    },
    { id: 'styles', label: translate(lang, 'ribbonGroupStyles'), commands: ['styles-pane'] },
    {
      id: 'editing',
      label: translate(lang, 'ribbonGroupEditing'),
      commands: ['find', 'replace', 'select-all'],
    },
  ])
</script>

<CommandBar
  editor={activeEditor ?? editor}
  documentEditor={editor}
  {commands}
  {lang}
  {groups}
  {onError}
  label={translate(lang, 'ribbonTabHome')}
/>
