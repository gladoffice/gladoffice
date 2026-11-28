<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- File › Document properties… (docs/spec/font-embedding.md, 2): Docs' sections in the shared
     dialog (@gladoffice/ui DocumentPropertiesDialog). Fonts holds the shared Embed fonts row
     and list; its commit stores a changed setting (the data side marks the document unsaved).
     Cancel commits nothing. The list and the font data load on open. -->
<script lang="ts">
  import type { Component } from 'svelte'
  import type { Lang, Params } from '@gladoffice/i18n'
  import {
    sameFontEmbedSetting,
    type FontEmbedSetting,
    type FontEmbedState,
  } from '@gladoffice/platform/font-embed'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import DocumentPropertiesDialog, {
    type DocumentPropertiesSection,
  } from '@gladoffice/ui/svelte/DocumentPropertiesDialog.svelte'
  import { loadFontEmbedding } from './font-embedding-data'
  import { fontEmbedText } from './font-embed-text'
  import DocInfoFields from '@gladoffice/ui/svelte/DocInfoFields.svelte'
  import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
  import {
    DOC_INFO_FIELDS,
    cleanDocInfo,
    sameDocInfo,
    type DocInfo,
    type DocInfoField,
  } from '@gladoffice/ooxml-repair/doc-info-fields'

  let {
    onClose,
    lang,
    info,
  }: {
    onClose(): void
    lang: Lang
    /** the document's Info: the file's as opened, the one chosen in this session, a setter */
    info: {
      opened(): Uint8Array | undefined
      chosen(): DocInfo | null
      choose(value: DocInfo): void
    }
  } = $props()
  const t = (key: StringKey, params?: Params) => translate(lang, key, params)

  const listT = $derived(fontEmbedText(lang))

  type Embedding = { state(): Promise<FontEmbedState>; set(setting: FontEmbedSetting): void }
  let embedding = $state.raw<Embedding | null>(null)
  let fonts = $state.raw<FontEmbedState | undefined>()
  let List = $state.raw<Component<any> | undefined>()
  let edited: FontEmbedSetting | undefined

  $effect(() => {
    let live = true
    void import('@gladoffice/fonts/FontEmbedList.svelte').then((module) => {
      if (live) List = module.default
    })
    void loadFontEmbedding()
      .then(async ({ currentFontEmbedding }) => {
        const current = currentFontEmbedding()
        if (!live || !current) return
        embedding = current
        const state = await current.state()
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
    if (edited && embedding && fonts && !sameFontEmbedSetting(edited, fonts.setting))
      embedding.set(edited)
  }

  // Info (docs/spec/document-info.md): the session's choice, else the file's as opened
  const INFO_KEYS: Record<DocInfoField, StringKey> = {
    title: 'appDocInfoTitle',
    author: 'appDocInfoAuthor',
    subject: 'appDocInfoSubject',
    keywords: 'appDocInfoKeywords',
    category: 'appDocInfoCategory',
    comments: 'appDocInfoComments',
    company: 'appDocInfoCompany',
  }
  // svelte-ignore state_referenced_locally
  const shownInfo: DocInfo = info.chosen() ?? readDocInfo(info.opened() ?? new Uint8Array())
  let editedInfo: DocInfo | undefined
  /** Info: stores the edited fields when they differ from the document's */
  function commitInfo(): void {
    if (editedInfo && !sameDocInfo(editedInfo, shownInfo)) info.choose(cleanDocInfo(editedInfo))
  }

  // a new section is one more entry here (its snippet below, its commit above)
  const sections: DocumentPropertiesSection[] = $derived([
    { id: 'info', label: t('appDocInfo'), content: infoSection, commit: commitInfo },
    { id: 'fonts', label: t('ribbonFonts'), content: fontsSection, commit: commitFonts },
  ])
</script>

{#snippet infoSection()}
  <DocInfoFields
    fields={DOC_INFO_FIELDS.map((id) => ({
      id,
      label: t(INFO_KEYS[id]),
      multiline: id === 'comments',
    }))}
    values={shownInfo}
    onChange={(values) => (editedInfo = values)}
  />
{/snippet}

{#snippet fontsSection()}
  {#if List}
    <List
      embedding={fonts}
      t={listT}
      onChange={(setting: FontEmbedSetting) => (edited = setting)}
    />
  {/if}
{/snippet}

<DocumentPropertiesDialog
  title={t('appDocPropsTitle')}
  class="docs-document-properties"
  labels={{ ok: t('appOk'), cancel: t('appCancel'), close: t('appClose') }}
  {sections}
  {onClose}
/>
