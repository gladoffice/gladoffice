<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Code mode's pane (docs/spec/svg-editor.md, Code mode): what Save writes, edited and
     applied through the same reading as the replaceMarkup op. Mounted with the first use of
     Code mode and kept, hidden, so a draft and its undo history stay for the tab's life. -->
<script lang="ts">
  import type { CodeField } from '@gladoffice/code'
  import { drawingFromMarkup, serializeSvgFile } from '../../io/svg-file'
  import { getEditor } from '../../store/editor.svelte'
  import { ReplaceProjectCommand } from '../../utils/file-operations'

  const editor = getEditor()
  const { t } = editor

  const initial = serializeSvgFile(editor.document.project)
  let shown = $state(initial)
  let draft = $state(initial)
  let error = $state<string | null>(null)
  let field = $state<CodeField>()
  // Code & Text's entry, loaded whole: a static import would split CodeMirror out of its
  // chunk, one request more in Code & Text's first open (svg-editor.md, Code mode)
  let loadFailed = false
  function loadField() {
    loadFailed = false
    return import('@gladoffice/code')
      .then((code) => code.CodeField)
      .catch((reason: unknown) => {
        loadFailed = true
        throw reason
      })
  }
  let codeField = $state(loadField())
  let pane = $state<HTMLElement>()
  const open = $derived(editor.mode.code)
  const dirty = $derived(draft !== shown)

  // offline before the chunk was cached: opening Code mode again tries again
  $effect(() => {
    if (open && loadFailed) codeField = loadField()
  })

  function showDrawing(): void {
    const text = serializeSvgFile(editor.document.project)
    shown = draft = text
    field?.show(text)
  }

  // follows the drawing after its edits settle; unapplied edits are never overwritten, and
  // typing undone back to the shown text catches up
  $effect(() => {
    void editor.document.project
    if (!open || dirty) return
    const timer = setTimeout(showDrawing, 200)
    return () => clearTimeout(timer)
  })

  function apply(): void {
    if (!dirty) return
    let read: ReturnType<typeof drawingFromMarkup>
    try {
      read = drawingFromMarkup(draft, editor.document.project.name)
    } catch (reason) {
      error = (reason as Error).message
      return
    }
    error = null
    shown = draft
    editor.selection.clear()
    editor.document.execute(ReplaceProjectCommand(read.project, 'Apply code'))
    editor.showToasts(read.warnings)
  }

  function discard(): void {
    error = null
    showDrawing()
  }

  const toCanvas = () =>
    pane?.closest('.gladoffice-svg')?.querySelector<HTMLElement>('.canvas-viewport')?.focus()

  // the field's own history undoes the typing; the drawing's must not run as well
  function keepUndo(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && /^[yz]$/i.test(event.key))
      event.stopPropagation()
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
  bind:this={pane}
  class="code-pane"
  hidden={!open}
  aria-label={t('code.region')}
  onkeydown={keepUndo}
>
  <div class="code-pane-bar">
    {#if dirty}<span class="code-pane-state">{t('code.notApplied')}</span>{/if}
    <button type="button" data-command="svg.code.discard" disabled={!dirty} onclick={discard}
      >{t('code.discard')}</button
    >
    <button
      type="button"
      class="code-pane-apply"
      data-command="svg.code.apply"
      aria-keyshortcuts="Control+Enter Meta+Enter"
      disabled={!dirty}
      onclick={apply}>{t('code.apply')}</button
    >
  </div>
  {#if error}<p class="code-pane-error" role="alert">{t('code.error', { error })}</p>{/if}
  <div class="code-pane-field">
    {#await codeField then CodeField}
      <CodeField
        bind:this={field}
        text={draft}
        label={t('code.region')}
        onEdit={(text) => (draft = text)}
        onSubmit={apply}
        onEscape={toCanvas}
      />
    {:catch}
      <p class="code-pane-error" role="alert">{t('code.loadFailed')}</p>
    {/await}
  </div>
</section>

<style>
  .code-pane {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex-direction: column;
    border-inline-start: 1px solid var(--border);
    background: var(--surface);
    grid-area: code;
  }

  .code-pane[hidden] {
    display: none;
  }

  .code-pane-bar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    padding: var(--space-2);
    border-bottom: 1px solid var(--border);
  }

  .code-pane-bar button {
    height: var(--control-height);
    padding: 0 var(--space-4);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    color: var(--text);
    background: var(--surface);
    font-size: var(--text-sm);
    cursor: pointer;
  }

  .code-pane-bar .code-pane-apply {
    border-color: transparent;
    color: var(--svg-on-accent);
    background: var(--svg-accent);
  }

  .code-pane-bar button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .code-pane-state {
    margin-inline-end: auto;
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }

  .code-pane-error {
    margin: 0;
    padding: var(--space-2);
    color: var(--danger);
    font-size: var(--text-sm);
    white-space: pre-wrap;
  }

  .code-pane-field {
    flex: 1;
    min-height: 0;
    direction: ltr;
  }

  :global(.gladoffice-svg.is-code) {
    grid-template-areas:
      'menu menu menu menu'
      'toolbar canvas code side'
      'timeline timeline timeline timeline';
    grid-template-columns:
      var(--svg-tool-rail-width) minmax(0, 1fr) minmax(0, 1fr)
      var(--svg-inspector-width);
  }

  @media (max-width: 720px) {
    :global(.gladoffice-svg.is-code) {
      grid-template-areas:
        'menu menu'
        'toolbar canvas'
        'code code'
        'side side'
        'timeline timeline';
      grid-template-columns: var(--svg-tool-rail-width) minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr) minmax(0, 1fr) auto auto;
    }

    .code-pane {
      border-top: 1px solid var(--border);
      border-inline-start: 0;
    }
  }
</style>
