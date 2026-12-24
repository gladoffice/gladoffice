<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- One project tab's text, in the document editor's own CodeMirror setup
     (docs/spec/editors/code-text.md, Project folder). Every open tab keeps its view, so its
     undo history and cursor survive switching tabs. -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { EditorState, StateEffect } from '@codemirror/state'
  import { EditorView } from '@codemirror/view'
  import { editorSetup } from '../editor-setup'
  import { loadSyntax, syntaxFor } from '../languages'
  import { endingOf, lineEndingExtension } from '../line-endings'

  let {
    path,
    text,
    onEdit,
    onSave,
    onView,
  }: {
    path: string
    /** the text it opens with */
    text: string
    onEdit: (text: string) => void
    onSave: () => void
    /** the view as it mounts, null as it goes */
    onView: (view: EditorView | null) => void
  } = $props()

  let host: HTMLDivElement

  onMount(() => {
    const name = untrack(() => path)
    // the byte-order mark is not shown, and stays in the file
    const [, bom, doc] = untrack(() => /^(\uFEFF?)([^]*)$/.exec(text))!
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc,
        extensions: [
          ...editorSetup([{ key: 'Mod-s', preventDefault: true, run: () => (onSave(), true) }]),
          lineEndingExtension(endingOf(doc!)),
          EditorView.contentAttributes.of({ 'aria-label': name, spellcheck: 'false' }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onEdit(bom + update.state.sliceDoc())
          }),
        ],
      }),
    })
    onView(view)
    let gone = false
    void loadSyntax(syntaxFor(name), name).then((language) => {
      if (!gone && language) view.dispatch({ effects: StateEffect.appendConfig.of(language) })
    })
    return () => {
      gone = true
      onView(null)
      view.destroy()
    }
  })
</script>

<div class="code-project-text" data-project-text={path} bind:this={host}></div>
