<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- File › Document properties… (docs/spec/document-info.md, Editors): Sheets' Info section
     in the shared dialog (@gladoffice/ui DocumentPropertiesDialog). The fields show the
     Info chosen in this session, else the workbook's as opened; OK stores a change through
     the bridge, which marks the workbook unsaved; Cancel stores nothing. Loaded on open. -->
<script lang="ts">
  import DocumentPropertiesDialog, {
    type DocumentPropertiesSection,
  } from '@gladoffice/ui/svelte/DocumentPropertiesDialog.svelte'
  import DocInfoFields from '@gladoffice/ui/svelte/DocInfoFields.svelte'
  import { cleanDocInfo, sameDocInfo, type DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
  import { getChrome } from '../context'

  const chrome = getChrome()
  const t = $derived(chrome.t)

  const labels = $derived({
    title: t('dlgDocInfoTitle'),
    keywords: t('dlgDocInfoKeywords'),
    subject: t('dlgDocInfoSubject'),
    category: t('dlgDocInfoCategory'),
    company: t('dlgDocInfoCompany'),
  })

  /** undefined while the workbook's Info is read */
  let shown = $state.raw<DocInfo | undefined>()
  let edited: DocInfo | undefined
  $effect(() => {
    let live = true
    void (chrome.docInfo?.read() ?? Promise.resolve({}))
      .catch(() => ({}))
      .then((info) => {
        if (live) shown = info
      })
    return () => {
      live = false
    }
  })

  function commit(): void {
    if (shown && edited && !sameDocInfo(edited, shown)) chrome.docInfo?.choose(cleanDocInfo(edited))
  }

  const sections: DocumentPropertiesSection[] = $derived([
    { id: 'info', label: t('dlgDocInfo'), content: infoSection, commit },
  ])
</script>

{#snippet infoSection()}
  {#if shown}
    <DocInfoFields
      lang={chrome.lang}
      {labels}
      office
      values={shown}
      onChange={(info) => (edited = info)}
    />
  {/if}
{/snippet}

<DocumentPropertiesDialog
  title={t('dlgDocPropsTitle')}
  class="sheets-document-properties"
  labels={{ ok: t('dlgOk'), cancel: t('dlgCancel'), close: t('dlgClose') }}
  {sections}
  onClose={chrome.closeDialog}
/>
