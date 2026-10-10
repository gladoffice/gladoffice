<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render References in Svelte with live permissions and document-scoped dialogs. -->
<script lang="ts">
  import { onDestroy, untrack, type ComponentProps } from 'svelte'
  import type { Editor } from '@tiptap/core'
  import { citationText, type SourceInfo } from '@gladoffice/docx-engine'
  import type { ZoteroCommand } from '@gladoffice/docs-core/shared/ipc'
  import { translate, type TFunc, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    insertReferencesToc,
    updateReferencesToc,
    insertReferenceCitation,
    insertReferencesBibliography,
    insertReferenceCaption,
    insertReferenceIndexMark,
    insertReferencesIndex,
  } from '../renderer/references-actions'
  import { keepDocumentFocus } from '../renderer/ribbon-focus'
  import type { ReferencesProps } from './references-props'
  import Icon from './ReferencesIcon.svelte'
  import CaptionDialog from './ReferencesCaptionDialog.svelte'
  import SourceDialog from './ReferencesSourceDialog.svelte'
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
  const zoteroShown = $derived(props.zoteroAvailable !== false && !!props.onZoteroCommand)
  let zoteroBusy = $state<ZoteroCommand | null>(null)
  let zoteroRequest = 0
  let zoteroEditor: Editor | undefined
  let zoteroDocument: unknown
  type DialogState = {
    kind: 'caption' | 'source' | 'index'
    editor: Editor
    documentKey: unknown
    opener: HTMLElement | null
    initial: string
    at: number
  }
  let dialog = $state.raw<DialogState | null>(null)
  const buttons: Partial<Record<StringKey, HTMLButtonElement>> = {}
  const closeMenu = () => props.setDropdown(() => null)
  const alert = (message: string) => (props.onAlert ?? window.alert)(message)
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
    const enabled = writable && zoteroShown
    untrack(() => {
      if (dialog && (dialog.editor !== editor || dialog.documentKey !== documentKey)) dialog = null
      if (!enabled || zoteroEditor !== editor || zoteroDocument !== documentKey) {
        zoteroRequest++
        zoteroBusy = null
      }
      zoteroEditor = editor
      zoteroDocument = documentKey
    })
  })
  onDestroy(() => {
    disposed = true
    zoteroRequest++
  })
  function command(run: () => StringKey | void, close = false) {
    if (allowed()) {
      const errorKey = run()
      if (errorKey) alert(t(errorKey))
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
  async function runZotero(command: ZoteroCommand) {
    if (!allowed() || !zoteroShown || zoteroBusy || !props.onZoteroCommand) return
    closeMenu()
    if (props.zoteroNoteFields) {
      alert(t('zoteroNoteFieldsUnsupported'))
      return
    }
    const editor = props.editor
    const documentKey = props.documentKey
    const host = props.onZoteroCommand
    const request = ++zoteroRequest
    const current = () =>
      request === zoteroRequest &&
      allowed() &&
      zoteroShown &&
      editor === props.editor &&
      documentKey === props.documentKey &&
      host === props.onZoteroCommand
    zoteroBusy = command
    try {
      const result = await host(command)
      if (current() && !result.ok)
        alert(
          t(
            result.errorCode === 'connection-refused'
              ? 'zoteroConnectionError'
              : 'zoteroOperationError',
          ),
        )
    } catch {
      if (current()) alert(t('zoteroOperationError'))
    } finally {
      if (!disposed && request === zoteroRequest) zoteroBusy = null
    }
  }
  function escape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.isComposing || !props.dropdown || dialog) return
    event.preventDefault()
    event.stopPropagation()
    const key =
      props.dropdown === 'citation'
        ? 'ribbonCitation'
        : props.dropdown === 'index'
          ? 'ribbonIndex'
          : 'zoteroDocumentSettings'
    buttons[key]?.focus()
    closeMenu()
  }
  function keepFocus(event: PointerEvent | MouseEvent) {
    if (!(event.target instanceof Element) || event.target.closest('.modal-backdrop')) return
    keepDocumentFocus(props.editor, event)
  }
</script>

{#snippet big(
  label: StringKey,
  tip: StringKey,
  icon: ComponentProps<typeof Icon>['kind'],
  run: () => void,
  menu?: string,
  busy = false,
)}
  <button
    bind:this={buttons[label]}
    class="rb-big"
    data-reference-command={label}
    disabled={!writable || busy}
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
  {#if zoteroShown}
    <div class="ribbon-group">
      <div class="ribbon-group-items">
        {@render big(
          'zoteroCitation',
          'zoteroCitationTip',
          'Citation',
          () => void runZotero('addEditCitation'),
          undefined,
          zoteroBusy !== null,
        )}
        {@render big(
          'zoteroBibliography',
          'zoteroBibliographyTip',
          'Book',
          () => void runZotero('addEditBibliography'),
          undefined,
          zoteroBusy !== null,
        )}
        {@render big(
          'zoteroRefresh',
          'zoteroRefreshTip',
          'Refresh',
          () => void runZotero('refresh'),
          undefined,
          zoteroBusy !== null,
        )}
        <div class="rb-split-wrap">
          {@render big(
            'zoteroDocumentSettings',
            'zoteroDocumentSettingsTip',
            'Citation',
            () => {
              if (!zoteroBusy) toggle('zotero-settings')
            },
            'zotero-settings',
            zoteroBusy !== null,
          )}
          {#if props.dropdown === 'zotero-settings'}<div data-rb-panel="" class="layout-menu">
              <button
                disabled={!writable || zoteroBusy !== null}
                onclick={() => void runZotero('setDocPrefs')}
                >{t('zoteroDocumentPreferences')}</button
              >
              <button
                disabled={!writable || zoteroBusy !== null}
                onclick={() => void runZotero('removeCodes')}>{t('zoteroRemoveCodes')}</button
              >
            </div>{/if}
        </div>
      </div>
      <div class="ribbon-group-label">{t('zoteroGroup')}</div>
    </div>
    <div class="ribbon-sep"></div>
  {/if}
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
            <button disabled={!writable} onclick={() => openDialog('source')}
              >{t('ribbonAddNewSource')}</button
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
            <button disabled={!writable} onclick={() => openDialog('index')}
              >{t('ribbonMarkEntry')}</button
            >
            <button
              disabled={!writable}
              onclick={() => command(() => insertReferencesIndex(props.editor, t), true)}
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
      {#if active.kind === 'caption'}<CaptionDialog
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
        />
      {:else if active.kind === 'source'}<SourceDialog
          sources={props.sources}
          lang={props.lang}
          disabled={!writable}
          onAdd={(value) => source(active, value)}
          onClose={() => {
            if (dialog === active) dialog = null
          }}
          returnFocus={active.opener}
        />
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
