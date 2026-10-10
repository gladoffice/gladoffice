<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import type { DocsCommandRegistry } from '@gladoffice/docs-core/commands'
  import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
  import { keepDocumentFocus } from '../renderer/ribbon-focus'

  let {
    editor,
    documentEditor,
    commands,
    lang,
    label,
    groups,
    onError,
  }: {
    editor: Editor
    documentEditor?: Editor
    commands: DocsCommandRegistry
    lang: Lang
    label: string
    groups?: readonly { id: string; label: string; commands: readonly string[] }[]
    onError: (error: unknown) => void
  } = $props()

  let items = $state<ReturnType<DocsCommandRegistry['list']>>([])
  $effect(() => {
    setModuleLang(lang)
    items = commands.list()
  })

  $effect(() => {
    const currentEditor = editor
    const registry = commands
    const refresh = () => {
      if (!currentEditor.isDestroyed) items = registry.list()
    }
    const keydown = (event: KeyboardEvent) => {
      if (currentEditor.isDestroyed) return
      const active = document.activeElement
      const inEditor =
        active === document.body || (!!active && currentEditor.view.dom.contains(active))
      void perform(() => registry.dispatchShortcut(event, { inEditor }))
    }
    const observed = new Set([currentEditor, documentEditor].filter((value) => value !== undefined))
    for (const observedEditor of observed) {
      observedEditor.on('transaction', refresh)
      observedEditor.on('update', refresh)
    }
    refresh()
    window.addEventListener('keydown', keydown, true)
    return () => {
      for (const observedEditor of observed) {
        observedEditor.off('transaction', refresh)
        observedEditor.off('update', refresh)
      }
      window.removeEventListener('keydown', keydown, true)
    }
  })

  async function perform(operation: () => Promise<boolean>): Promise<void> {
    try {
      if ((await operation()) && !editor.isDestroyed) items = commands.list()
    } catch (error) {
      if (!editor.isDestroyed) onError(error)
    }
  }
</script>

<div class="docs-command-bar" role="toolbar" aria-label={label}>
  {#each groups ?? [{ id: 'commands', label, commands: items.map((item) => item.id) }] as group (group.id)}
    <div class="ribbon-group" role="group" aria-label={group.label}>
      <div class="ribbon-group-items">
        {#each group.commands as id (id)}
          {@const item = items.find((item) => item.id === id)}
          {#if item}
            <button
              type="button"
              data-command={item.id}
              title={item.label}
              disabled={!item.enabled}
              aria-pressed={item.checked}
              onpointerdown={(event) => keepDocumentFocus(editor, event)}
              onmousedown={(event) => keepDocumentFocus(editor, event)}
              onclick={() => void perform(() => commands.execute(item.id))}>{item.label}</button
            >
          {/if}
        {/each}
      </div>
      {#if groups}<div class="ribbon-group-label">{group.label}</div>{/if}
    </div>
  {/each}
</div>
