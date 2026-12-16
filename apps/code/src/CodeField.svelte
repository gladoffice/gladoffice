<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Code & Text's code field for another editor's pane (the SVG editor's Code mode): the same
     CodeMirror look and keys, XML only, no search panel (its labels are not translated). -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { EditorState, Prec, Transaction } from '@codemirror/state'
  import {
    EditorView,
    drawSelection,
    highlightActiveLine,
    highlightSpecialChars,
    keymap,
    lineNumbers,
  } from '@codemirror/view'
  import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
  import { bracketMatching, syntaxHighlighting } from '@codemirror/language'
  import { xml } from '@codemirror/lang-xml'
  import { codeHighlight, codeTheme } from './theme'
  import './code-tokens.css'

  let {
    text,
    label,
    onEdit,
    onSubmit,
    onEscape,
  }: {
    text: string
    label: string
    onEdit(text: string): void
    onSubmit(): void
    onEscape(): void
  } = $props()

  let host: HTMLDivElement
  let view: EditorView | undefined

  /**
   * Shows `next` in place of the text, replacing only the part that differs, so the scroll
   * position and the cursor stay; not a step of the field's own undo history.
   */
  export function show(next: string): void {
    if (!view) return
    const now = view.state.doc.toString()
    if (now === next) return
    let from = 0
    while (from < now.length && from < next.length && now[from] === next[from]) from++
    let to = now.length
    let end = next.length
    while (to > from && end > from && now[to - 1] === next[end - 1]) {
      to--
      end--
    }
    view.dispatch({
      changes: { from, to, insert: next.slice(from, end) },
      annotations: Transaction.addToHistory.of(false),
    })
  }

  onMount(() => {
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: text,
        extensions: [
          lineNumbers(),
          highlightSpecialChars(),
          history(),
          drawSelection(),
          bracketMatching(),
          highlightActiveLine(),
          xml(),
          syntaxHighlighting(codeHighlight),
          codeTheme,
          EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false' }),
          Prec.high(
            keymap.of([
              { key: 'Mod-Enter', preventDefault: true, run: () => (onSubmit(), true) },
              { key: 'Escape', run: () => (onEscape(), true) },
            ]),
          ),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onEdit(update.state.doc.toString())
          }),
        ],
      }),
    })
    return () => view?.destroy()
  })
</script>

<div class="code-field" bind:this={host}></div>

<style>
  .code-field {
    height: 100%;
    min-height: 0;
    overflow: hidden;
  }
</style>
