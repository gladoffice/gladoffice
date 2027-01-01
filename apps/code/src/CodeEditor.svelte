<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { onMount, untrack } from 'svelte'
  import { Compartment, EditorState, Transaction } from '@codemirror/state'
  import { EditorView } from '@codemirror/view'
  import { redo, redoDepth, undo, undoDepth } from '@codemirror/commands'
  import { openSearchPanel } from '@codemirror/search'
  import { editorSetup } from './editor-setup'
  import FileMenu from '@gladoffice/ui/FileMenu.svelte'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { menuRowsKey } from '@gladoffice/ui/svelte/menu'
  import QuickAccess from '@gladoffice/ui/QuickAccess.svelte'
  import { contentFrame } from '@gladoffice/ui/content-frame'
  import MenuBar, { type MenuBarMenu } from '@gladoffice/ui/svelte/MenuBar.svelte'
  import ShortcutsButton from '@gladoffice/ui/svelte/ShortcutsButton.svelte'
  import { normalizeLang, platformShortcuts } from '@gladoffice/i18n'
  import {
    TEXT_ENCODING_LABELS,
    TEXT_ENCODINGS,
    type Platform,
    type TextEncodingName,
  } from '@gladoffice/platform'
  import type { ProjectHost } from './project/agent'
  import { canCopyEditorError, copyEditorError } from '@gladoffice/platform/error-report'
  import { loadSyntax, syntaxFor, syntaxNames, type Syntax } from './languages'
  import type { Token } from 'marked'
  import {
    MARKUP_LIMITS,
    isMarkupLimitError,
    lexMarkdownOffThread,
    type MarkupLimit,
  } from '@gladoffice/markdown-docx/off-thread'
  import { diagramBlocksIn, diagramDrawer, type Diagrams } from './diagrams'
  import { containsMath, loadMath, type MathSupport } from './math'
  import {
    markdownSource,
    previewKindFor,
    previewPage,
    printDocument,
    svgImageUrl,
    textPrintDocument,
  } from './preview'
  import {
    endingHistory,
    endingIn,
    endingOf,
    lineEndingExtension,
    setEnding,
    withEnding,
    type LineEnding,
  } from './line-endings'
  import { searchPhrases, translate, type CodeKey, type CodeStrings } from './strings'
  import type { Params } from '@gladoffice/i18n'

  let {
    printTarget,
    platform,
    text,
    name,
    encoding,
    bom,
    saveEncoding,
    canReopen,
    notice = null,
    onReopenEncoding,
    onSaveEncoding,
    lang,
    strings,
    onEdit,
    onOpen,
    onSave,
    onSaveAs,
    onExportWord,
    onExportEpub,
    onView,
    unsaved = false,
    failure = null,
    diff = null,
    canCompareDisk = false,
    onCompareDisk,
    onCloseDiff,
    onProjectHost,
    onProjectUnsaved,
  }: {
    printTarget: HTMLElement
    /** the project folder's picker and dialogs (docs/spec/editors/code-text.md, Project folder) */
    platform?: Platform
    text: string
    name: string
    /** what the file was read as */
    encoding: TextEncodingName
    bom: boolean
    /** what the next Save writes */
    saveEncoding: TextEncodingName
    /** Reopen with encoding: only for an unedited file from disk */
    canReopen: boolean
    /** what the last Save did differently from what was asked */
    notice?: string | null
    /** the file's text read in another encoding, or null when that is not possible */
    onReopenEncoding: (encoding: TextEncodingName) => string | null
    onSaveEncoding: (encoding: TextEncodingName) => void
    lang: string
    strings: CodeStrings
    /** a change of the state `before`; the text itself is read from the view when it is needed */
    onEdit: (before: EditorState) => void
    onOpen: () => void
    onSave: () => void
    onSaveAs: () => void
    onExportWord: (text: string) => Promise<void>
    /** Markdown as EPUB (docs/spec/viewers.md, Docs and Markdown export to EPUB) */
    onExportEpub?: (text: string) => Promise<void>
    onView: (view: EditorView) => void
    /** an edit no save holds yet: quick access's Save is enabled */
    unsaved?: boolean
    /** a failed export, shown in the status line with Copy error details */
    failure?: { message: string; error: unknown } | null
    /** the open diff view's sides (docs/spec/editors/code-text.md, Compare) */
    diff?: { before: string; after: string; beforeLabel: string } | null
    /** File › Compare with file on disk: only for a file with a handle */
    canCompareDisk?: boolean
    onCompareDisk: () => Promise<void>
    onCloseDiff: () => void
    /** the panel's folder for the assistant's project tools */
    onProjectHost?: (host: ProjectHost) => void
    /** project tabs with unsaved edits: closing the tab, window or app asks first */
    onProjectUnsaved?: (count: number) => void
  } = $props()

  const t = (key: CodeKey, params?: Params) => translate(strings, key, params)
  // The file name and starting text are fixed for this editor's lifetime.
  const initialText = untrack(() => text)
  // A save under a new name (Untitled.txt → notes.md) changes the preview and syntax.
  const previewKind = $derived(previewKindFor(name))
  // Markdown through @gladoffice/markdown-docx, HTML through html2docx
  const wordExport = $derived(previewKind === 'markdown' || previewKind === 'html')
  let wrap = $state(false)
  // the browser's spelling check: off for code, a toggle for prose
  let spelling = $state(false)
  // the open menu of the Outline and syntax menu bars (docs/spec/editors/code-text.md)
  let outlineOpen = $state<string | null>(null)
  let syntaxOpen = $state<string | null>(null)
  let showPreview = $state(untrack(() => previewKindFor(name)) !== null)
  let showProject = $state(false)
  // the panel's code loads on first use and then stays, with its tabs
  let projectMounted = $state(false)
  // the text as the editor holds it: every break in the file's ending (an unedited file
  // still saves its own bytes). Typing updates it after a pause (readAfterPause).
  let current = $state(untrack(() => withEnding(initialText, endingOf(initialText))))
  let syntax = $state<Syntax>(untrack(() => syntaxFor(name)))
  // a new file type brings its own syntax and turns its preview on; a new base name
  // (a new document named from its heading as it is typed) keeps the user's choices
  const fileType = (fileName: string) => `${syntaxFor(fileName)} ${previewKindFor(fileName)}`
  let named = untrack(() => fileType(name))
  $effect.pre(() => {
    if (fileType(name) === named) return
    named = fileType(name)
    syntax = syntaxFor(name)
    showPreview = previewKindFor(name) !== null
  })
  // the history quick access offers (docs/spec/shell.md, Quick access)
  let canUndo = $state(false)
  let canRedo = $state(false)
  let line = $state(1)
  let column = $state(1)
  // the ending most breaks have (docs/spec/conversions.md, Line-ending picker)
  let lineEnding = $state<LineEnding>(untrack(() => endingOf(initialText)))
  // the status bar's names: GBK, not GBK (GB18030)
  const shortName = (name: TextEncodingName) => TEXT_ENCODING_LABELS[name].replace(/ \(.*\)$/, '')
  const encodingName = $derived(
    shortName(encoding) +
      (bom && saveEncoding === encoding ? ' BOM' : '') +
      (saveEncoding === encoding ? '' : ` → ${shortName(saveEncoding)}`),
  )
  let statusMenu = $state<'encoding' | 'eol' | null>(null)
  /** the Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button) */
  let shortcutsOpen = $state(false)
  // a reopen replaces the text without counting as an edit
  let reopening = false
  let host: HTMLDivElement
  let root: HTMLDivElement
  let view: EditorView | undefined
  const wrapping = new Compartment()
  const language = new Compartment()
  // the editor's label and CodeMirror's panel words, in the interface language
  const labels = new Compartment()
  const interfaceText = () => [
    // tabindex: see CodeField
    EditorView.contentAttributes.of({ 'aria-label': t('editorLabel', { name }), tabindex: '0' }),
    EditorState.phrases.of(searchPhrases(strings)),
  ]
  const spellcheck = new Compartment()
  const separator = new Compartment()

  /** Markdown headings (not inside code fences), for the outline */
  const headings = $derived.by(() => {
    if (previewKind !== 'markdown') return []
    const found: { level: number; text: string; line: number }[] = []
    let fence = false
    // the editor's own lines: sliceDoc joined them with this separator
    for (const [index, line] of current.split(lineEnding === 'CRLF' ? '\r\n' : '\n').entries()) {
      if (/^\s*(```|~~~)/.test(line)) fence = !fence
      const match = !fence && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
      if (match) found.push({ level: match[1]!.length, text: match[2]!, line: index + 1 })
    }
    return found
  })

  function goToLine(number: number): void {
    outlineOpen = null
    if (!view) return
    const line = view.state.doc.line(number)
    view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true })
    view.focus()
  }

  // KaTeX loads the first time a Markdown file shows a formula.
  let math = $state.raw<MathSupport | undefined>()
  const mathFor = (text: string) =>
    previewKind === 'markdown' && containsMath(text) ? loadMath() : Promise.resolve(math)
  $effect(() => {
    if (!math) void mathFor(current).then((loaded) => (math = loaded))
  })
  // Markdown is lexed in a worker with the Markdown limits (docs/spec/quality.md, Malformed
  // files): `marked` is quadratic on some input. The page renders the tokens.
  type Lexed = { text: string; tokens: Token[] } | { text: string; refused: MarkupLimit }
  const lexPreview = async (text: string, math: boolean, signal?: AbortSignal): Promise<Lexed> => {
    try {
      const options = { math, ...(signal ? { signal } : {}) }
      return { text, tokens: await lexMarkdownOffThread(markdownSource(text), options) }
    } catch (error) {
      return { text, refused: isMarkupLimitError(error) ? error.reason : 'too-complex' }
    }
  }
  let lexed = $state.raw<Lexed | undefined>()
  $effect(() => {
    if (previewKind !== 'markdown' || !showPreview) return
    // an edit stops the lex of the text before it, which the new one would wait behind
    const edited = new AbortController()
    void lexPreview(current, !!math, edited.signal).then((result) => {
      if (!edited.signal.aborted) lexed = result
    })
    return () => edited.abort()
  })
  // Mermaid and WaveDrom load the first time a Markdown file shows their diagram; renders are
  // kept by kind and source, and dropped once no block uses them.
  const diagrams: Diagrams = new Map()
  const drawer = diagramDrawer(diagrams)
  let diagramsDrawn = $state(0)
  const drawDiagrams = async (tokens: Token[]) => {
    if (previewKind !== 'markdown') return
    if (await drawer(diagramBlocksIn(tokens))) diagramsDrawn++
  }
  $effect(() => {
    if (lexed && 'tokens' in lexed) void drawDiagrams(lexed.tokens)
  })
  const extras = $derived.by(() => {
    void diagramsDrawn
    return { math, diagrams, diagramLabel: t('diagram') }
  })
  // HTML and SVG are sanitised on the page, so they take the Markdown size limit too
  // (docs/spec/quality.md, Markdown and HTML limits)
  const pageTooLarge = (text: string) =>
    (previewKind === 'html' || previewKind === 'svg') && text.length > MARKUP_LIMITS.maxChars
  const previewRefused = $derived(
    pageTooLarge(current)
      ? 'too-large'
      : previewKind === 'markdown' && lexed && 'refused' in lexed
        ? lexed.refused
        : null,
  )
  // the frame's page, made inert; a note says when remote content was left out
  const framed = $derived(
    !previewKind || previewKind === 'svg' || !showPreview || previewRefused
      ? null
      : previewKind !== 'markdown'
        ? previewPage(previewKind, current, { ...extras, tsv: /\.tsv$/i.test(name) })
        : // until the first tokens arrive, the frame is there with an empty page
          previewPage('markdown', lexed && 'tokens' in lexed ? lexed.text : '', {
            ...extras,
            tokens: lexed && 'tokens' in lexed ? lexed.tokens : [],
          }),
  )
  // A keystroke never copies the whole text (a 100 MB log would type with lag): the outline
  // and the preview read it once typing pauses.
  let pauseTimer: number | undefined
  function readAfterPause(): void {
    clearTimeout(pauseTimer)
    pauseTimer = window.setTimeout(() => {
      if (view) current = view.state.sliceDoc()
    }, 250)
  }
  /** the text now, for an export or a print started before the pause ends */
  const textNow = () => view?.state.sliceDoc() ?? current

  onMount(() => {
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: current,
        extensions: [
          ...editorSetup([{ key: 'Mod-p', preventDefault: true, run: () => (void print(), true) }]),
          separator.of(lineEndingExtension(untrack(() => lineEnding))),
          endingHistory(separator),
          wrapping.of([]),
          language.of([]),
          labels.of(interfaceText()),
          spellcheck.of(EditorView.contentAttributes.of({ spellcheck: 'false' })),
          EditorView.updateListener.of((update) => {
            canUndo = undoDepth(update.state) > 0
            canRedo = redoDepth(update.state) > 0
            if (update.selectionSet || update.docChanged) {
              const head = update.state.selection.main.head
              const at = update.state.doc.lineAt(head)
              line = at.number
              column = head - at.from + 1
            }
            // a reopen has set it already
            if (endingIn(update.state) !== lineEnding) {
              lineEnding = endingIn(update.state)
              current = update.state.sliceDoc()
              onEdit(update.startState)
            }
            if (!update.docChanged) return
            readAfterPause()
            if (!reopening) onEdit(update.startState)
          }),
        ],
      }),
    })
    onView(view)
    // CodeMirror gives the focus back to the text when a panel closes only while the panel
    // holds it, and Safari takes it away on a press of a button: it stays in the field
    host.addEventListener('mousedown', (event) => {
      if ((event.target as Element).closest('.cm-panel button')) event.preventDefault()
    })
    return () => {
      clearTimeout(pauseTimer)
      view?.destroy()
      printFrame?.remove()
    }
  })

  // Ctrl/⌘+P from the shell or outside the text: the same print as File › Print
  $effect(() => {
    const request = (event: Event) => {
      event.preventDefault()
      void print()
    }
    printTarget.addEventListener('gladoffice-print-request', request)
    return () => printTarget.removeEventListener('gladoffice-print-request', request)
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
  // this editor's own print frame; another editor in the page keeps its own
  let printFrame: HTMLIFrameElement | undefined
  async function print(): Promise<void> {
    const text = textNow()
    const loaded = await mathFor(text)
    const markdown = previewKindFor(name) === 'markdown' ? await lexPreview(text, !!loaded) : null
    if (markdown && 'tokens' in markdown) await drawDiagrams(markdown.tokens)
    printFrame?.remove()
    const frame = (printFrame = document.createElement('iframe'))
    frame.className = 'code-print'
    frame.setAttribute('sandbox', 'allow-modals allow-same-origin')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    frame.addEventListener('load', () => frame.contentWindow?.print(), { once: true })
    // a page over the limits prints as its text
    frame.srcdoc = trustedHtml(
      (markdown && 'refused' in markdown) || pageTooLarge(text)
        ? textPrintDocument(name, text)
        : printDocument(name, text, {
            ...extras,
            math: loaded,
            ...(markdown && 'tokens' in markdown ? { tokens: markdown.tokens } : {}),
          }),
    )
    document.body.append(frame)
  }

  /**
   * Every line ending becomes the chosen one. CodeMirror keeps lines, not breaks: the
   * separator decides how the text is joined, so this is the edit Save writes.
   */
  function setLineEnding(ending: LineEnding): void {
    closeStatusMenu()
    if (ending !== lineEnding) view?.dispatch({ effects: setEnding.of(ending) })
  }

  function reopenWith(next: TextEncodingName): void {
    closeStatusMenu()
    const reread = onReopenEncoding(next)
    if (reread === null || !view) return
    lineEnding = endingOf(reread)
    reopening = true
    try {
      view.dispatch({ effects: separator.reconfigure(lineEndingExtension(lineEnding)) })
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: withEnding(reread, lineEnding) },
        annotations: Transaction.addToHistory.of(false),
      })
    } finally {
      reopening = false
    }
  }

  function saveWith(next: TextEncodingName): void {
    closeStatusMenu()
    onSaveEncoding(next)
  }

  // the status menus close on Escape, Tab, a pick (the focus back on their button) or a press
  // elsewhere; the first item takes focus
  let picker: HTMLElement | null = null
  function toggleStatusMenu(menu: 'encoding' | 'eol', event: MouseEvent): void {
    picker = event.currentTarget as HTMLElement
    statusMenu = statusMenu === menu ? null : menu
  }
  function closeStatusMenu(): void {
    statusMenu = null
    picker?.focus()
  }
  $effect(() => {
    if (!statusMenu) return
    return onPressOutside(
      () => null,
      () => (statusMenu = null),
      { selector: '.code-status-menu, .code-status-picker' },
    )
  })
  const focusFirst = (menu: HTMLElement) => {
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }

  $effect(() => {
    view?.dispatch({ effects: wrapping.reconfigure(wrap ? EditorView.lineWrapping : []) })
  })
  $effect(() => {
    view?.dispatch({
      effects: spellcheck.reconfigure(
        EditorView.contentAttributes.of({ spellcheck: String(spelling) }),
      ),
    })
  })
  const outlineMenus: MenuBarMenu[] = $derived([
    {
      id: 'outline',
      label: t('outline'),
      data: 'code-outline',
      command: 'toolbar.outline',
      extra: outlineRows,
    },
  ])
  // the syntax menu is named after the current syntax
  const syntaxLabel = (id: Syntax) => (id === 'plain' ? t('plainText') : syntaxNames[id])
  const syntaxMenus: MenuBarMenu[] = $derived([
    {
      id: 'syntax',
      label: syntaxLabel(syntax),
      data: 'code-syntax',
      command: 'toolbar.syntax',
      entries: () =>
        (['plain', ...Object.keys(syntaxNames)] as Syntax[]).map((id) => ({
          label: syntaxLabel(id),
          checked: syntax === id,
          command: `toolbar.syntax.${id}`,
          run: () => (syntax = id),
        })),
    },
  ])

  $effect(() => {
    const text = interfaceText()
    view?.dispatch({ effects: labels.reconfigure(text) })
  })
</script>

<div
  class="gladoffice-code"
  class:code-ltr={syntax !== 'plain' && syntax !== 'markdown'}
  bind:this={root}
>
  <div class="code-toolbar gladoffice-file-row gladoffice-form">
    <FileMenu
      {lang}
      {onOpen}
      {onSave}
      {onSaveAs}
      extraItems={[
        ...(wordExport
          ? [
              {
                label: t('exportWord'),
                command: 'file.exportWord',
                separatorBefore: true,
                onSelect: () => void onExportWord(textNow()),
              },
            ]
          : []),
        ...(previewKind === 'markdown' && onExportEpub
          ? [
              {
                label: t('exportEpub'),
                command: 'file.exportEpub',
                onSelect: () => void onExportEpub(textNow()),
              },
            ]
          : []),
        {
          label: t('print'),
          command: 'file.print',
          shortcut: '⌘P',
          separatorBefore: !wordExport,
          onSelect: () => void print(),
        },
        ...(canCompareDisk
          ? [
              {
                label: t('compareDisk'),
                command: 'file.compareDisk',
                separatorBefore: true,
                onSelect: () => void onCompareDisk(),
              },
            ]
          : []),
      ]}
    />
    <QuickAccess
      {lang}
      canSave={unsaved}
      {canUndo}
      {canRedo}
      {onSave}
      onUndo={() => view && undo(view)}
      onRedo={() => view && redo(view)}
      search={() =>
        import('./command-search').then((m) =>
          m.source({
            root: () => root,
            lang: () => lang,
            strings: () => strings,
            syntaxMenus: () => syntaxMenus,
          }),
        )}
    />
    {#if previewKind === 'markdown'}
      <div class="code-outline-bar">
        <MenuBar label={t('outline')} menus={outlineMenus} bind:open={outlineOpen} />
      </div>
    {/if}
    <div class="code-tools gladoffice-toolbar" role="group" aria-label={t('toolbar')}>
      {#if platform}
        <button
          type="button"
          class="gladoffice-tool-button"
          aria-label={t('projectPanel')}
          title={t('projectPanel')}
          data-command="toolbar.project"
          aria-pressed={showProject}
          onclick={() => {
            showProject = !showProject
            projectMounted = true
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"
            ><path d="M1.5 4.5v8h13v-7H7.5L6 4H1.5ZM4 8h8M4 10.5h5" /></svg
          >
        </button>
      {/if}
      <button
        type="button"
        class="gladoffice-tool-button"
        aria-label={t('find')}
        title={`${t('find')} (${platformShortcuts('⌘F', normalizeLang(lang))})`}
        data-command="toolbar.find"
        onclick={find}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3.5 3.5" /></svg
        >
      </button>
      <button
        type="button"
        class="gladoffice-tool-button"
        aria-label={t('wrap')}
        title={t('wrap')}
        data-command="toolbar.wrap"
        aria-pressed={wrap}
        onclick={() => (wrap = !wrap)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path d="M2 4h12M2 8h9.5a2.5 2.5 0 0 1 0 5H8m0 0 2-2m-2 2 2 2M2 12h3" /></svg
        >
      </button>
      <button
        type="button"
        class="gladoffice-tool-button"
        aria-label={t('checkSpelling')}
        title={t('checkSpelling')}
        data-command="toolbar.checkSpelling"
        aria-pressed={spelling}
        onclick={() => (spelling = !spelling)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true"
          ><path
            d="M2 11 4.5 4 7 11M3 8.8h3M9 11V4h2.2a1.7 1.7 0 0 1 0 3.4H9h2.6a1.8 1.8 0 0 1 0 3.6H9M2 14h12"
          /></svg
        >
      </button>
      {#if previewKind}
        <button
          type="button"
          class="gladoffice-tool-button"
          aria-label={t('preview')}
          title={t('preview')}
          data-command="toolbar.preview"
          aria-pressed={showPreview}
          onclick={() => (showPreview = !showPreview)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"
            ><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M8 2.5v11" /></svg
          >
        </button>
      {/if}
    </div>
    <div class="code-syntax-bar">
      <MenuBar label={t('syntax')} menus={syntaxMenus} bind:open={syntaxOpen} />
    </div>
  </div>
  {#if diff}
    {@const sides = diff}
    {#await Promise.all( [import('./DiffView.svelte'), loadSyntax(syntax, name)] ) then [{ default: DiffView }, language]}
      <DiffView
        {...sides}
        afterLabel={t('diffCurrent')}
        language={language ?? []}
        {strings}
        onClose={onCloseDiff}
      />
    {/await}
  {/if}
  <!-- hidden, not removed, while the diff shows: the editor keeps its state and history -->
  <!-- kept mounted while hidden: its open tabs and unsaved edits stay -->
  {#if platform && projectMounted}
    {#await import('./project/ProjectPanel.svelte') then { default: ProjectPanel }}
      <div class="code-project-host" hidden={!showProject}>
        <ProjectPanel {platform} {strings} onHost={onProjectHost} onUnsaved={onProjectUnsaved} />
      </div>
    {/await}
  {/if}
  <div
    class="code-body"
    class:split={previewKind && showPreview}
    style:display={diff ? 'none' : null}
  >
    <div class="code-source" bind:this={host}></div>
    {#if previewKind && showPreview}
      <div class="code-preview" role="region" aria-label={t('previewOf', { name })}>
        {#if previewRefused}
          <p class="code-preview-notice" role="status">
            {previewRefused === 'too-large'
              ? t('previewTooLarge', { limit: MARKUP_LIMITS.maxChars / 1024 / 1024 })
              : t('previewTooComplex')}
          </p>
        {:else if previewKind === 'svg'}
          <img src={svgImageUrl(current)} alt={t('previewOf', { name })} />
        {:else if framed}
          {#if framed.removed}
            <p class="code-preview-notice">{t('remoteNotLoaded')}</p>
          {/if}
          <!-- on the content origin (docs/spec/architecture.md, Outside content) -->
          <iframe
            title={t('previewOf', { name })}
            {@attach contentFrame('show', { html: framed.html })}
          ></iframe>
        {/if}
      </div>
    {/if}
  </div>
  <div class="code-status" data-status-bar>
    {#if failure}
      <!-- docs/spec/quality.md, Bug reports -->
      {@const failed = failure}
      <span class="code-failure" role="alert"
        >{failed.message}{#if canCopyEditorError(failed.error)}
          <button
            type="button"
            class="code-failure-copy"
            onclick={() => copyEditorError(failed.error, 'code')}>{t('copyErrorDetails')}</button
          >{/if}</span
      >
    {:else if notice}
      <span class="code-notice" role="status">{notice}</span>
    {:else}
      <span>{t('position', { line, col: column })}</span>
    {/if}
    <span class="code-status-end" role="group" aria-label={t('statusBar')}>
      <span>{syntax === 'plain' ? t('plainText') : syntaxNames[syntax]}</span>
      <button
        type="button"
        class="code-status-picker code-encoding-picker"
        data-command="status.encoding"
        title={t('encodingPicker')}
        aria-haspopup="menu"
        aria-expanded={statusMenu === 'encoding'}
        onclick={(event) => toggleStatusMenu('encoding', event)}>{encodingName}</button
      >
      <button
        type="button"
        class="code-status-picker code-eol-picker"
        data-command="status.lineEnding"
        title={t('lineEndingPicker')}
        aria-haspopup="menu"
        aria-expanded={statusMenu === 'eol'}
        onclick={(event) => toggleStatusMenu('eol', event)}>{lineEnding}</button
      >
      <!-- the bar's last control, as there is no zoom (docs/spec/editors.md, Keyboard shortcuts
           button); `?` is typed text here, so no key opens the list -->
      <ShortcutsButton
        label={t('shortcuts')}
        keys=""
        class="code-shortcuts"
        onclick={() => (shortcutsOpen = true)}
      />
    </span>
    {#if statusMenu === 'encoding'}
      <div
        class="code-status-menu"
        role="menu"
        tabindex="-1"
        aria-label={t('encodingPicker')}
        onkeydown={(event) => menuRowsKey(event, closeStatusMenu)}
        use:focusFirst
      >
        {#each [['reopen', t('reopenWithEncoding')], ['save', t('saveWithEncoding')]] as [group, label] (group)}
          <div role="group" aria-label={label} data-group={group}>
            <span class="code-status-menu-heading" aria-hidden="true">{label}</span>
            {#each TEXT_ENCODINGS as name (name)}
              <button
                type="button"
                role="menuitemradio"
                data-value={name}
                aria-checked={(group === 'reopen' ? encoding : saveEncoding) === name}
                disabled={group === 'reopen' && !canReopen}
                onclick={() => (group === 'reopen' ? reopenWith(name) : saveWith(name))}
                >{TEXT_ENCODING_LABELS[name]}</button
              >
            {/each}
          </div>
        {/each}
      </div>
    {:else if statusMenu === 'eol'}
      <div
        class="code-status-menu"
        role="menu"
        tabindex="-1"
        aria-label={t('lineEndingPicker')}
        onkeydown={(event) => menuRowsKey(event, closeStatusMenu)}
        use:focusFirst
      >
        <div role="group" aria-label={t('lineEndingPicker')} data-group="eol">
          {#each ['LF', 'CRLF'] as const as ending (ending)}
            <button
              type="button"
              role="menuitemradio"
              data-value={ending}
              aria-checked={lineEnding === ending}
              onclick={() => setLineEnding(ending)}>{ending}</button
            >
          {/each}
        </div>
      </div>
    {/if}
  </div>
</div>
{#if shortcutsOpen}
  {#await import('./ShortcutsList.svelte') then { default: ShortcutsList }}
    <ShortcutsList {lang} {strings} onClose={() => (shortcutsOpen = false)} />
  {/await}
{/if}

<!-- the Outline menu's rows: a Markdown file's headings, indented by level -->
{#snippet outlineRows()}
  {#each headings as heading, index (index)}
    <button
      type="button"
      role="menuitem"
      style:padding-inline-start="{10 + (heading.level - 1) * 12}px"
      onclick={() => goToLine(heading.line)}
      ><span class="code-outline-text">{heading.text}</span></button
    >
  {:else}
    <p class="code-outline-empty">{t('noHeadings')}</p>
  {/each}
{/snippet}
