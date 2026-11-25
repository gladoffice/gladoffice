<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- File › Document properties… (docs/spec/font-embedding.md, 2) in Design, Slides, Website &
     App and Video: the artboard's sections in the shared dialog (@gladoffice/ui
     DocumentPropertiesDialog). Fonts holds the shared Embed fonts row and list; its commit
     stores a changed setting (the data side marks the document unsaved). Cancel commits
     nothing. Loaded on open, with the list and the font data. -->
<script lang="ts">
  import type { Component } from 'svelte'
  import {
    sameFontEmbedSetting,
    type FontEmbedSetting,
    type FontEmbedState,
  } from '@gladoffice/platform/font-embed'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import DocumentPropertiesDialog, {
    type DocumentPropertiesSection,
  } from '@gladoffice/ui/svelte/DocumentPropertiesDialog.svelte'
  import { ui } from '../uiState.svelte'
  import { loadFontEmbedding } from './font-embedding-data'
  import DocInfoFields from '@gladoffice/ui/svelte/DocInfoFields.svelte'
  import {
    DOC_INFO_FIELDS,
    cleanDocInfo,
    sameDocInfo,
    type DocInfo,
    type DocInfoField,
  } from '@gladoffice/ooxml-repair/doc-info-fields'
  import { resolveKind } from '../../export/html/kind'

  const open = $derived(ui.dialog === 'document-properties')
  const close = () => (ui.dialog = null)

  let fonts = $state.raw<FontEmbedState | undefined>()
  let List = $state.raw<Component<any> | undefined>()
  let edited: FontEmbedSetting | undefined
  let data: Awaited<ReturnType<typeof loadFontEmbedding>> | undefined

  $effect(() => {
    if (!open) return
    let live = true
    fonts = undefined
    edited = undefined
    void import('@gladoffice/fonts/FontEmbedList.svelte').then((module) => {
      if (live) List = module.default
    })
    void loadFontEmbedding()
      .then(async (module) => {
        data = module
        const state = await module.fontEmbedState(editor)
        if (live) fonts = state
      })
      .catch(() => {
        // the fonts could not be read: the list stays on "Reading the fonts…", OK changes nothing
      })
    return () => {
      live = false
    }
  })

  /** Fonts: stores the edited setting when it differs from the document's */
  function commitFonts(): void {
    if (edited && data && fonts && !sameFontEmbedSetting(edited, fonts.setting))
      data.setFontEmbedSetting(editor, edited)
  }

  // Info (docs/spec/document-info.md): a deck has every field, the other kinds title and author
  const INFO_LABELS: Record<DocInfoField, Parameters<typeof t>[0]> = {
    title: 'Title|document properties',
    author: 'Author|document properties',
    subject: 'Subject|document properties',
    keywords: 'Keywords|document properties',
    category: 'Category|document properties',
    comments: 'Comments|document properties',
    company: 'Company|document properties',
  }
  const infoFields = $derived(
    (resolveKind(editor.doc) === 'deck' ? DOC_INFO_FIELDS : (['title', 'author'] as const)).map(
      (id) => ({ id, label: t(INFO_LABELS[id]), multiline: id === 'comments' }),
    ),
  )
  let editedInfo: DocInfo | undefined
  $effect(() => {
    if (open) editedInfo = undefined
  })
  /** Info: one undo step when a field changed; the fields not shown stay */
  function commitInfo(): void {
    const current = editor.doc.info ?? {}
    const next = editedInfo && cleanDocInfo({ ...current, ...editedInfo })
    if (!next || sameDocInfo(next, current)) return
    editor.mapDocument((doc) => {
      doc.info = next
    })
  }

  // a new section is one more entry here (its snippet below, its commit above)
  const sections: DocumentPropertiesSection[] = $derived([
    {
      id: 'info',
      label: t('Info|document properties'),
      content: infoSection,
      commit: commitInfo,
    },
    { id: 'fonts', label: t('Fonts'), content: fontsSection, commit: commitFonts },
  ])
</script>

{#snippet infoSection()}
  <DocInfoFields
    fields={infoFields}
    values={editor.doc.info ?? {}}
    onChange={(values) => (editedInfo = values)}
  />
{/snippet}

{#snippet fontsSection()}
  {#if List}
    <List embedding={fonts} {t} onChange={(setting: FontEmbedSetting) => (edited = setting)} />
  {/if}
{/snippet}

{#if open}
  <DocumentPropertiesDialog
    title={t('Document properties')}
    class="artboard-document-properties"
    labels={{ ok: t('OK'), cancel: t('Cancel'), close: t('Close') }}
    {sections}
    onClose={close}
  />
{/if}
