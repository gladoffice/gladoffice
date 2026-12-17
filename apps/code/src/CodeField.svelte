<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Code & Text's code field for another editor's pane (the SVG editor's Code mode): the same
     CodeMirror look and keys, XML only, no search panel (its labels are not translated). -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { Compartment, EditorState, Prec } from '@codemirror/state'
  import {
    EditorView,
    drawSelection,
    highlightActiveLine,
    highlightSpecialChars,
    keymap,
    lineNumbers,
  } from '@codemirror/view'
  import { defaultKeymap, history, historyKeymap, redo } from '@codemirror/commands'
  import { bracketMatching, syntaxHighlighting } from '@codemirror/language'
  import { loadSyntax } from './languages'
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

  const undoHistory = new Compartment()
  // the XML syntax loads as Code & Text loads it, apart from its first open
  const syntax = new Compartment()

  /**
   * Shows `next` in place of the text, replacing only the part that differs, so the scroll
   * position stays. The field's undo history starts again: typing undone across a
   * replacement would put pieces of both texts together.
   */
  export function show(next: string): void {
    if (!view) return
    const now = view.state.doc.toString()
    if (now === next) return
    view.dispatch({ effects: undoHistory.reconfigure([]) })
    let from = 0
    while (from < now.length && from < next.length && now[from] === next[from]) from++
    let to = now.length
    let end = next.length
    while (to > from && end > from && now[to - 1] === next[end - 1]) {
      to--
      end--
    }
    view.dispatch({ changes: { from, to, insert: next.slice(from, end) } })
    view.dispatch({ effects: undoHistory.reconfigure(history()) })
  }

  onMount(() => {
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: text,
        extensions: [
          lineNumbers(),
          highlightSpecialChars(),
          undoHistory.of(history()),
          drawSelection(),
          bracketMatching(),
          highlightActiveLine(),
          syntax.of([]),
          syntaxHighlighting(codeHighlight),
          codeTheme,
          // axe counts a contenteditable without tabindex as no keyboard way into a scrolling
          // .cm-scroller (scrollable-region-focusable); tabindex 0 keeps the same Tab order
          EditorView.contentAttributes.of({
            'aria-label': label,
            spellcheck: 'false',
            tabindex: '0',
          }),
          Prec.high(
            keymap.of([
              { key: 'Mod-Enter', preventDefault: true, run: () => (onSubmit(), true) },
              { key: 'Escape', run: () => (onEscape(), true) },
              // the pane promises both redo keys on every system
              { key: 'Mod-Shift-z', preventDefault: true, run: redo },
              { key: 'Mod-y', preventDefault: true, run: redo },
            ]),
          ),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onEdit(update.state.doc.toString())
          }),
        ],
      }),
    })
    // offline without the language chunk the field stays plain text
    loadSyntax('xml', 'drawing.svg').then(
      (language) => {
        if (language) view?.dispatch({ effects: syntax.reconfigure(language) })
      },
      () => {},
    )
    return () => {
      view?.destroy()
      view = undefined
    }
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
