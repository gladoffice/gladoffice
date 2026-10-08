<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { Compartment, EditorState } from '@codemirror/state'
  import {
    EditorView,
    drawSelection,
    highlightActiveLine,
    highlightActiveLineGutter,
    highlightSpecialChars,
    keymap,
    lineNumbers,
  } from '@codemirror/view'
  import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
  import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
  import { bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language'
  import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import { loadSyntax, syntaxFor } from './languages'
  import { previewDocument, previewKindFor, svgImageUrl } from './preview'
  import { codeHighlight, codeTheme } from './theme'
  import { translate, type CodeKey, type CodeStrings } from './strings'
  import type { Params } from '@gladoffice/i18n'

  let {
    text,
    name,
    lang,
    strings,
    onEdit,
    onOpen,
    onSave,
    onSaveAs,
    onView,
  }: {
    text: string
    name: string
    lang: string
    strings: CodeStrings
    onEdit: (text: string) => void
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    onView: (view: EditorView) => void
  } = $props()

  const t = (key: CodeKey, params?: Params) => translate(strings, key, params)
  // The file name and starting text are fixed for this editor's lifetime.
  const initialText = untrack(() => text)
  const previewKind = untrack(() => previewKindFor(name))
  let wrap = $state(false)
  let showPreview = $state(previewKind !== null)
  let current = $state(initialText)
  let host: HTMLDivElement
  let view: EditorView | undefined
  const wrapping = new Compartment()
  const language = new Compartment()
  const labels = new Compartment()

  // The preview follows typing with a short pause.
  let previewText = $state(initialText)
  let previewTimer: number | undefined
  $effect(() => {
    const value = current
    clearTimeout(previewTimer)
    previewTimer = window.setTimeout(() => (previewText = value), 250)
    return () => clearTimeout(previewTimer)
  })

  onMount(() => {
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: initialText,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: true }),
          syntaxHighlighting(codeHighlight),
          codeTheme,
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...searchKeymap,
            ...historyKeymap,
            indentWithTab,
          ]),
          // Keep Windows line endings when the file has them.
          /\r\n/.test(initialText) ? EditorState.lineSeparator.of('\r\n') : [],
          wrapping.of([]),
          language.of([]),
          labels.of(EditorView.contentAttributes.of({ 'aria-label': t('editorLabel', { name }) })),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return
            // sliceDoc joins lines with the document's own line separator.
            current = update.state.sliceDoc()
            onEdit(current)
          }),
        ],
      }),
    })
    onView(view)
    void loadSyntax(syntaxFor(name), name).then((extension) => {
      if (extension && view) view.dispatch({ effects: language.reconfigure(extension) })
    })
    return () => view?.destroy()
  })

  $effect(() => {
    view?.dispatch({ effects: wrapping.reconfigure(wrap ? EditorView.lineWrapping : []) })
  })
  $effect(() => {
    const label = t('editorLabel', { name })
    view?.dispatch({
      effects: labels.reconfigure(EditorView.contentAttributes.of({ 'aria-label': label })),
    })
  })
</script>

<div class="gladoffice-code">
  <div class="code-toolbar">
    <FileMenu {lang} {onOpen} {onSave} {onSaveAs} />
    <label class="code-toggle"><input type="checkbox" bind:checked={wrap} /> {t('wrap')}</label>
    {#if previewKind}
      <label class="code-toggle"
        ><input type="checkbox" bind:checked={showPreview} /> {t('preview')}</label
      >
    {/if}
  </div>
  <div class="code-body" class:split={previewKind && showPreview}>
    <div class="code-source" bind:this={host}></div>
    {#if previewKind && showPreview}
      <div class="code-preview" role="region" aria-label={t('previewOf', { name })}>
        {#if previewKind === 'svg'}
          <img src={svgImageUrl(previewText)} alt={t('previewOf', { name })} />
        {:else}
          <iframe
            title={t('previewOf', { name })}
            sandbox=""
            srcdoc={previewDocument(previewKind, previewText)}
          ></iframe>
        {/if}
      </div>
    {/if}
  </div>
</div>
