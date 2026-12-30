<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Compare's read-only diff, loaded on first use (docs/spec/editors/code-text.md, Compare) -->
<script lang="ts">
  import { onMount } from 'svelte'
  import { EditorState, type Extension } from '@codemirror/state'
  import { EditorView, ViewPlugin, lineNumbers } from '@codemirror/view'
  import { syntaxHighlighting } from '@codemirror/language'
  import { MergeView, unifiedMergeView } from '@codemirror/merge'
  import { codeHighlight, codeTheme } from './theme'
  import { translate, type CodeStrings } from './strings'

  let {
    before,
    after,
    beforeLabel,
    afterLabel,
    language,
    strings,
    onClose,
  }: {
    before: string
    after: string
    beforeLabel: string
    afterLabel: string
    language: Extension
    strings: CodeStrings
    onClose: () => void
  } = $props()

  // the merge view's stock colours are fixed light-theme ones
  const diffTheme = EditorView.theme({
    '&.cm-merge-a .cm-changedLine, .cm-deletedChunk': { backgroundColor: 'var(--danger-bg)' },
    '&.cm-merge-b .cm-changedLine, .cm-inlineChangedLine': {
      backgroundColor: 'var(--success-bg)',
    },
    '&.cm-merge-a .cm-changedText, .cm-deletedChunk .cm-deletedText': {
      background: 'linear-gradient(var(--danger), var(--danger)) bottom/100% 2px no-repeat',
    },
    '&.cm-merge-b .cm-changedText': {
      background: 'linear-gradient(var(--success), var(--success)) bottom/100% 2px no-repeat',
    },
    '&.cm-merge-a .cm-changedLineGutter, .cm-deletedLineGutter': { background: 'var(--danger)' },
    '&.cm-merge-b .cm-changedLineGutter': { background: 'var(--success)' },
    '.cm-collapsedLines': {
      color: 'var(--text-secondary)',
      background: 'var(--surface-subtle)',
      outlineOffset: '-2px',
    },
  })

  // the merge view's "unchanged lines" rows are buttons for the mouse only: Tab stops on them
  // too (docs/spec/accessibility.md, Keyboard), and `keydown` below presses them
  const reachableRows = ViewPlugin.define((view) => {
    const reach = () => {
      for (const row of view.contentDOM.querySelectorAll<HTMLElement>('.cm-collapsedLines'))
        row.tabIndex = 0
    }
    // the rows of the first drawing are there only after this constructor
    view.requestMeasure({ read: reach })
    return { docViewUpdate: reach }
  })

  function keydown(event: KeyboardEvent) {
    if (event.key === 'Escape') return onClose()
    const row = event.target as HTMLElement
    if (!row.matches('.cm-collapsedLines') || (event.key !== 'Enter' && event.key !== ' ')) return
    event.preventDefault()
    row.click()
  }

  // before the row's own click handler, which removes it and would drop the focus with it: the
  // caret goes to the first of the lines it hides
  function click({ target }: MouseEvent) {
    if (!(target instanceof HTMLElement) || !target.matches('.cm-collapsedLines')) return
    const view = EditorView.findFromDOM(target)!
    view.dispatch({ selection: { anchor: view.posAtDOM(target) } })
    view.focus()
  }

  let host: HTMLDivElement
  let close: HTMLButtonElement
  let root: HTMLDivElement

  onMount(() => {
    const extensions = [
      lineNumbers(),
      EditorState.readOnly.of(true),
      EditorState.phrases.of({
        '$ unchanged lines': translate(strings, 'diffUnchanged', { count: '$' }),
      }),
      syntaxHighlighting(codeHighlight),
      codeTheme,
      diffTheme,
      reachableRows,
      language,
    ]
    const named = (label: string) => EditorView.contentAttributes.of({ 'aria-label': label })
    const collapseUnchanged = {}
    // one column where the preview stacks too (code.css), following the window's width
    const narrow = matchMedia('(max-width: 720px)')
    const build = () =>
      narrow.matches
        ? new EditorView({
            parent: host,
            doc: after,
            extensions: [
              ...extensions,
              named(afterLabel),
              unifiedMergeView({ original: before, mergeControls: false, collapseUnchanged }),
            ],
          })
        : new MergeView({
            parent: host,
            a: { doc: before, extensions: [...extensions, named(beforeLabel)] },
            b: { doc: after, extensions: [...extensions, named(afterLabel)] },
            collapseUnchanged,
          })
    let view = build()
    const relayout = () => {
      view.destroy()
      view = build()
    }
    narrow.addEventListener('change', relayout)
    // on the pane: Escape closes while focus is in it, never another tab's
    root.addEventListener('keydown', keydown)
    root.addEventListener('click', click, true)
    close.focus()
    return () => {
      root.removeEventListener('keydown', keydown)
      root.removeEventListener('click', click, true)
      narrow.removeEventListener('change', relayout)
      view.destroy()
    }
  })
</script>

<div class="code-diff" role="region" aria-label={`${beforeLabel} → ${afterLabel}`} bind:this={root}>
  <div class="code-diff-bar gladoffice-form">
    <span>{beforeLabel}</span>
    <span>{afterLabel}</span>
    <button type="button" data-command="diff.close" bind:this={close} onclick={onClose}
      >{translate(strings, 'diffClose')}</button
    >
  </div>
  {#if before === after}
    <p class="code-diff-same" role="status">{translate(strings, 'diffSame')}</p>
  {/if}
  <div class="code-diff-body" bind:this={host}></div>
</div>

<style>
  .code-diff {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
  .code-diff-bar {
    display: grid;
    grid-template-columns: 1fr 1fr auto;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-secondary);
  }
  .code-diff-bar button {
    cursor: pointer;
  }
  .code-diff-same {
    margin: 0;
    padding: var(--space-2) var(--space-3);
  }
  .code-diff-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    background: var(--surface);
  }
</style>
