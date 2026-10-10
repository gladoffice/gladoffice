<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { Editor, type EditorOptions } from '@tiptap/core'
  import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
  import { bindDocsHost, type DocsHost } from '@gladoffice/docs-core/host'

  let {
    host,
    options = {},
    editor: suppliedEditor,
    onReady,
  }: {
    host: DocsHost
    options?: Partial<EditorOptions>
    /** A borrowed editor is mounted here; its controller owns destruction. */
    editor?: Editor
    onReady: (editor: Editor) => void
  } = $props()

  let element: HTMLDivElement
  onMount(() => {
    const editor =
      suppliedEditor ??
      new Editor({
        ...options,
        element,
        extensions: options.extensions ?? editorExtensions,
      })
    if (suppliedEditor) {
      suppliedEditor.unmount()
      suppliedEditor.mount(element)
    }
    const releaseHost = bindDocsHost(editor, host)
    onReady(editor)
    return () => {
      releaseHost()
      if (suppliedEditor) editor.unmount()
      else editor.destroy()
    }
  })
</script>

<div class="docs-editor-surface" bind:this={element}></div>
