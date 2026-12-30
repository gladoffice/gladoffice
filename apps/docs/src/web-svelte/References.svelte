<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onDestroy, untrack, type ComponentProps } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { citationText, type SourceInfo } from '@gladoffice/docx-engine'
  import { translate, type TFunc, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    insertReferencesToc,
    updateReferencesToc,
    insertReferenceCitation,
    insertReferencesBibliography,
    insertReferenceIndexMark,
    insertReferencesIndex,
  } from '@gladoffice/docs-core/editor/references'
  import { insertReferenceCaption } from '@gladoffice/docs-core/editor/insert-caption'
  import { closeMenuOnEscape, keepDocumentFocus } from '../renderer/ribbon-focus'
  import type { ReferencesProps } from './references-props'
  import Icon from './ReferencesIcon.svelte'
  import { docsDialogs } from './docs-dialogs'
  import IndexDialog from './ReferencesIndexDialog.svelte'
  let props: ReferencesProps = $props()
  const t: TFunc = (key, params) => translate(props.lang, key, params)
  let revision = $state(0)
  let disposed = false
  function allowed() {
    return (
      !disposed &&
      props.hasDoc &&
      props.canEdit !== false &&
      !props.readOnly &&
      (props.activeEditor === undefined || props.activeEditor === props.editor) &&
      !props.editor.isDestroyed &&
      props.editor.isEditable
    )
  }
  const writable = $derived.by(() => {
    void revision
    return allowed()
  })
  type DialogState = {
    kind: 'caption' | 'source' | 'index'
    editor: Editor
    documentKey: unknown
    opener: HTMLElement | null
    initial: string
    at: number
  }
  let dialog = $state.raw<DialogState | null>(null)
  // the Caption and Source dialogs load when they first open (docs-dialogs.ts)
  const CaptionDialog = $derived(docsDialogs.caption.component)
  const SourceDialog = $derived(docsDialogs.source.component)
  const buttons: Partial<Record<StringKey, HTMLButtonElement>> = {}
  const closeMenu = () => props.setDropdown(() => null)
  $effect(() => {
    const editor = props.editor
    const refresh = () => revision++
    editor.on('update', refresh).on('transaction', refresh).on('destroy', refresh)
    return () => {
      editor.off('update', refresh).off('transaction', refresh).off('destroy', refresh)
    }
  })
  $effect(() => {
    const editor = props.editor
    const documentKey = props.documentKey
    untrack(() => {
      if (dialog && (dialog.editor !== editor || dialog.documentKey !== documentKey)) dialog = null
    })
  })
  onDestroy(() => {
    disposed = true
  })
  function command(run: () => StringKey | void, close = false) {
    if (allowed()) {
      const errorKey = run()
      if (errorKey) props.onAlert?.(t(errorKey))
    }
    if (close) closeMenu()
  }
  function toggle(id: string) {
    if (allowed()) props.setDropdown((previous) => (previous === id ? null : id))
  }
  function openDialog(kind: DialogState['kind']) {
    if (!allowed()) return
    const { from, to } = props.editor.state.selection
    const openerKey =
      kind === 'caption' ? 'ribbonCaption' : kind === 'source' ? 'ribbonCitation' : 'ribbonIndex'
    dialog = {
      kind,
      editor: props.editor,
      documentKey: props.documentKey,
      opener: buttons[openerKey] ?? null,
      initial: props.editor.state.doc.textBetween(from, to, ' ').trim(),
      at: to,
    }
    closeMenu()
  }
  function current(request: DialogState) {
    return (
      allowed() &&
      dialog === request &&
      request.editor === props.editor &&
      request.documentKey === props.documentKey
    )
  }
  function caption(request: DialogState, label: string, text: string) {
    if (!current(request)) return
    insertReferenceCaption(props.editor, props.blocks, label, text, t)
    dialog = null
  }
  function source(request: DialogState, value: SourceInfo) {
    if (!current(request)) return
    props.onAddSource(value)
    dialog = null
  }
  function mark(request: DialogState, term: string) {
    if (!current(request)) return
    insertReferenceIndexMark(props.editor, term, request.at)
    dialog = null
  }
  const escape = (event: KeyboardEvent) =>
    closeMenuOnEscape(
      event,
      !!props.dropdown && !dialog,
      closeMenu,
      buttons[props.dropdown === 'citation' ? 'ribbonCitation' : 'ribbonIndex'],
    )
  function keepFocus(event: PointerEvent | MouseEvent) {
    if (!(event.target instanceof Element) || event.target.closest('dialog')) return
    keepDocumentFocus(props.editor, event)
  }
</script>

{#snippet big(
  label: StringKey,
  tip: StringKey,
  icon: ComponentProps<typeof Icon>['kind'],
  run: () => void,
  menu?: string,
)}
  <button
    bind:this={buttons[label]}
    class="rb-big"
    data-reference-command={label}
    data-command={`references.${label.replace(/^ribbon/, '')}`}
    aria-label={t(label)}
    disabled={!writable}
    data-tip={t(tip)}
    aria-expanded={menu ? props.dropdown === menu : undefined}
    aria-haspopup={menu ? 'true' : undefined}
    onclick={run}
  >
    <span class="rb-big-icon"
      ><Icon kind={icon} />{#if menu}<Icon kind="Caret" size={10} />{/if}</span
    ><span>{t(label)}</span>
  </button>
{/snippet}
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div style="display: contents" onpointerdown={keepFocus} onmousedown={keepFocus} onkeydown={escape}>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      {@render big('ribbonToc', 'ribbonTocTip', 'Toc', () =>
        command(() => insertReferencesToc(props.editor, t, props.headingPages)),
      )}
      {@render big('ribbonTocUpdate', 'ribbonTocUpdateTip', 'Refresh', () =>
        command(() => updateReferencesToc(props.editor, props.blocks, t, props.headingPages)),
      )}
    </div>
    <div class="ribbon-group-label">{t('ribbonToc')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      {@render big('ribbonFootnote', 'ribbonFootnoteTip', 'Footnote', () =>
        command(() => props.onInsertNote('footnote')),
      )}
      {@render big('ribbonEndnote', 'ribbonEndnoteTip', 'Endnote', () =>
        command(() => props.onInsertNote('endnote')),
      )}
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupFootnotes')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="ribbon-group">
    <div class="ribbon-group-items">
      <div class="rb-split-wrap">
        {@render big(
          'ribbonCitation',
          'ribbonCitationTip',
          'Citation',
          () => toggle('citation'),
          'citation',
        )}
        {#if props.dropdown === 'citation'}<div data-rb-panel="" class="layout-menu">
            {#each props.sources as source (source.tag)}<button
                data-source-tag={source.tag}
                data-tip={source.title}
                disabled={!writable}
                onclick={() =>
                  command(() => {
                    const current = props.sources.find((item) => item.tag === source.tag)
                    if (current) insertReferenceCitation(props.editor, current)
                  }, true)}>{citationText(source)} {source.title.slice(0, 12)}</button
              >{/each}
            <button
              disabled={!writable}
              data-command="references.add-source"
              onclick={() => openDialog('source')}>{t('ribbonAddNewSource')}</button
            >
          </div>{/if}
      </div>
      {@render big('ribbonBibliography', 'ribbonBibliographyTip', 'Book', () =>
        command(() => insertReferencesBibliography(props.editor, props.sources, t), true),
      )}
      {@render big('ribbonCaption', 'ribbonCaptionTip', 'Caption', () => openDialog('caption'))}
      <div class="rb-split-wrap">
        {@render big('ribbonIndex', 'ribbonIndexTip', 'Index', () => toggle('index'), 'index')}
        {#if props.dropdown === 'index'}<div data-rb-panel="" class="layout-menu">
            <button
              disabled={!writable}
              data-command="references.mark-entry"
              onclick={() => openDialog('index')}>{t('ribbonMarkEntry')}</button
            >
            <button
              disabled={!writable}
              data-command="references.insert-index"
              onclick={() =>
                command(() => insertReferencesIndex(props.editor, t, props.lang), true)}
              >{t('ribbonInsertIndex')}</button
            >
          </div>{/if}
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupCitationsIndex')}</div>
  </div>
  {#if dialog}
    {@const active = dialog}
    {#key active}
      {#if active.kind === 'caption'}{#if docsDialogs.caption.need() && CaptionDialog}<CaptionDialog
            editor={props.editor}
            blocks={props.blocks}
            {revision}
            lang={props.lang}
            disabled={!writable}
            onInsert={(label, text) => caption(active, label, text)}
            onClose={() => {
              if (dialog === active) dialog = null
            }}
            returnFocus={active.opener}
          />{/if}
      {:else if active.kind === 'source'}{#if docsDialogs.source.need() && SourceDialog}<SourceDialog
            sources={props.sources}
            lang={props.lang}
            disabled={!writable}
            onAdd={(value) => source(active, value)}
            onClose={() => {
              if (dialog === active) dialog = null
            }}
            returnFocus={active.opener}
          />{/if}
      {:else}<IndexDialog
          initial={active.initial}
          lang={props.lang}
          disabled={!writable}
          onSubmit={(term) => mark(active, term)}
          onClose={() => {
            if (dialog === active) dialog = null
          }}
          returnFocus={active.opener}
        />{/if}
    {/key}
  {/if}
</div>
