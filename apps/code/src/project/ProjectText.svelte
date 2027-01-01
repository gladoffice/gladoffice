<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- One project tab's text, in the document editor's own CodeMirror setup
     (docs/spec/editors/code-text.md, Project folder). Every open tab keeps its view, so its
     undo history and cursor survive switching tabs. -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { Compartment, EditorState } from '@codemirror/state'
  import { EditorView } from '@codemirror/view'
  import { editorSetup } from '../editor-setup'
  import { loadSyntax, syntaxFor } from '../languages'
  import { endingOf, lineEndingExtension } from '../line-endings'
  import type { OpenFile } from './files.svelte'

  let { file, onSave }: { file: OpenFile; onSave: () => void } = $props()

  let host: HTMLDivElement
  let view = $state.raw<EditorView>()
  const named = new Compartment()
  // the file's text as the view holds it
  let shown = untrack(() => file.saved ?? '')
  // the byte-order mark is not shown, and stays in the file
  const bom = untrack(() => /^\uFEFF?/.exec(file.saved ?? file.text)![0])

  onMount(() => {
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: shown.slice(bom.length),
        extensions: [
          ...editorSetup([{ key: 'Mod-s', preventDefault: true, run: () => (onSave(), true) }]),
          lineEndingExtension(endingOf(file.saved ?? file.text)),
          named.of([]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) file.text = shown = bom + update.state.sliceDoc()
          }),
        ],
      }),
    })
    return () => view!.destroy()
  })

  // a text the store staged goes in as one undoable edit
  $effect(() => {
    if (!view || file.text === shown) return
    const insert = file.text.slice(file.text.startsWith('\uFEFF') ? 1 : 0)
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert } })
  })

  // its label and syntax follow its name
  $effect(() => {
    const name = file.path
    const label = EditorView.contentAttributes.of({ 'aria-label': name, spellcheck: 'false' })
    view?.dispatch({ effects: named.reconfigure(label) })
    let gone = false
    void loadSyntax(syntaxFor(name), name).then((language) => {
      if (!gone && language) view?.dispatch({ effects: named.reconfigure([label, language]) })
    })
    return () => (gone = true)
  })
</script>

<div
  class="code-project-text"
  class:code-ltr={!['plain', 'markdown'].includes(syntaxFor(file.path))}
  data-project-text={file.path}
  bind:this={host}
></div>
