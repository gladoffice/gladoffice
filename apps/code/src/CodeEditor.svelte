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
  import {
    highlightSelectionMatches,
    openSearchPanel,
    search,
    searchKeymap,
  } from '@codemirror/search'
  import { bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language'
  import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import { platformShortcuts } from '@gladoffice/i18n'
  import type { TextEncodingName } from '@gladoffice/platform'
  import { loadSyntax, syntaxFor, syntaxNames, type Syntax } from './languages'
  import { mermaidBlocks, renderDiagrams, type Diagrams } from './diagrams'
  import { containsMath, loadMath, type MathSupport } from './math'
  import { previewDocument, previewKindFor, printDocument, svgImageUrl } from './preview'
  import { codeHighlight, codeTheme } from './theme'
  import { translate, type CodeKey, type CodeStrings } from './strings'
  import type { Params } from '@gladoffice/i18n'

  let {
    text,
    name,
    encoding,
    bom,
    lang,
    strings,
    onEdit,
    onOpen,
    onSave,
    onSaveAs,
    onExportWord,
    onView,
  }: {
    text: string
    name: string
    encoding: TextEncodingName
    bom: boolean
    lang: string
    strings: CodeStrings
    onEdit: (text: string) => void
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    onExportWord: (markdown: string) => Promise<void>
    onView: (view: EditorView) => void
  } = $props()

  const t = (key: CodeKey, params?: Params) => translate(strings, key, params)
  // The file name and starting text are fixed for this editor's lifetime.
  const initialText = untrack(() => text)
  const previewKind = untrack(() => previewKindFor(name))
  let wrap = $state(false)
  let showPreview = $state(previewKind !== null)
  let current = $state(initialText)
  let syntax = $state<Syntax>(untrack(() => syntaxFor(name)))
  let line = $state(1)
  let column = $state(1)
  const lineEndings = /\r\n/.test(initialText) ? 'CRLF' : 'LF'
  const encodingName = untrack(
    () =>
      ({ 'utf-8': 'UTF-8', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE' })[encoding] +
      (bom ? ' BOM' : ''),
  )
  let host: HTMLDivElement
  let view: EditorView | undefined
  const wrapping = new Compartment()
  const language = new Compartment()
  const labels = new Compartment()

  // The preview follows typing with a short pause.
  let previewText = $state(initialText)
  // KaTeX loads the first time a Markdown file shows a formula.
  let math = $state.raw<MathSupport | undefined>()
  const mathFor = (text: string) =>
    previewKind === 'markdown' && containsMath(text) ? loadMath() : Promise.resolve(math)
  $effect(() => {
    if (!math) void mathFor(previewText).then((loaded) => (math = loaded))
  })
  // Mermaid loads the first time a Markdown file shows a diagram; renders are
  // kept by source, and dropped once no block uses them.
  const diagrams: Diagrams = new Map()
  let diagramsDrawn = $state(0)
  const drawDiagrams = async (text: string) => {
    if (previewKind !== 'markdown') return
    const blocks = mermaidBlocks(text)
    if (!blocks.length) return
    const changed = await renderDiagrams(blocks, diagrams)
    for (const source of diagrams.keys()) if (!blocks.includes(source)) diagrams.delete(source)
    if (changed) diagramsDrawn++
  }
  $effect(() => void drawDiagrams(previewText))
  const extras = $derived.by(() => {
    void diagramsDrawn
    return { math, diagrams, diagramLabel: t('diagram') }
  })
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
            { key: 'Mod-p', preventDefault: true, run: () => (void print(), true) },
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
            if (update.selectionSet || update.docChanged) {
              const head = update.state.selection.main.head
              const at = update.state.doc.lineAt(head)
              line = at.number
              column = head - at.from + 1
            }
            if (!update.docChanged) return
            // sliceDoc joins lines with the document's own line separator.
            current = update.state.sliceDoc()
            onEdit(current)
          }),
        ],
      }),
    })
    onView(view)
    return () => {
      view?.destroy()
      document.querySelector('iframe.code-print')?.remove()
    }
  })

  // Each language pack loads on demand; a later choice wins over a slow load.
  $effect(() => {
    const chosen = syntax
    let stale = false
    void loadSyntax(chosen, name).then((extension) => {
      if (!stale) view?.dispatch({ effects: language.reconfigure(extension ?? []) })
    })
    return () => (stale = true)
  })

  function find(): void {
    if (view) openSearchPanel(view)
  }

  // Prints from a hidden frame: same origin so the page can call print(), but
  // sandboxed without scripts, and the document's own CSP blocks every load
  // except our own fonts.
  async function print(): Promise<void> {
    const [loaded] = await Promise.all([mathFor(current), drawDiagrams(current)])
    document.querySelector('iframe.code-print')?.remove()
    const frame = document.createElement('iframe')
    frame.className = 'code-print'
    frame.setAttribute('sandbox', 'allow-modals allow-same-origin')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    frame.addEventListener('load', () => frame.contentWindow?.print(), { once: true })
    frame.srcdoc = printDocument(name, current, { ...extras, math: loaded })
    document.body.append(frame)
  }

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
    <FileMenu
      {lang}
      {onOpen}
      {onSave}
      {onSaveAs}
      extraItems={[
        ...(previewKind === 'markdown'
          ? [
              {
                label: t('exportWord'),
                separatorBefore: true,
                onSelect: () => void onExportWord(current),
              },
            ]
          : []),
        {
          label: t('print'),
          shortcut: '⌘P',
          separatorBefore: previewKind !== 'markdown',
          onSelect: () => void print(),
        },
      ]}
    />
    <div class="code-tools" role="group">
      <button
        type="button"
        class="code-tool"
        title={`${t('find')} (${platformShortcuts('⌘F')})`}
        onclick={find}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3.5 3.5" /></svg
        >
        <span class="code-tool-label">{t('find')}</span>
      </button>
      <button
        type="button"
        class="code-tool"
        title={t('wrap')}
        aria-pressed={wrap}
        onclick={() => (wrap = !wrap)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M2 4h12M2 8h9.5a2.5 2.5 0 0 1 0 5H8m0 0 2-2m-2 2 2 2M2 12h3" /></svg
        >
        <span class="code-tool-label">{t('wrap')}</span>
      </button>
      {#if previewKind}
        <button
          type="button"
          class="code-tool"
          title={t('preview')}
          aria-pressed={showPreview}
          onclick={() => (showPreview = !showPreview)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"
            ><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M8 2.5v11" /></svg
          >
          <span class="code-tool-label">{t('preview')}</span>
        </button>
      {/if}
    </div>
    <select class="code-syntax" aria-label={t('syntax')} bind:value={syntax}>
      <option value="plain">{t('plainText')}</option>
      {#each Object.entries(syntaxNames) as [id, label] (id)}
        <option value={id}>{label}</option>
      {/each}
    </select>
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
            sandbox="allow-same-origin"
            srcdoc={previewDocument(previewKind, previewText, extras)}
          ></iframe>
        {/if}
      </div>
    {/if}
  </div>
  <div class="code-status">
    <span>{t('position', { line, col: column })}</span>
    <span class="code-status-end">
      <span>{syntax === 'plain' ? t('plainText') : syntaxNames[syntax]}</span>
      <span>{encodingName}</span>
      <span>{lineEndings}</span>
    </span>
  </div>
</div>
