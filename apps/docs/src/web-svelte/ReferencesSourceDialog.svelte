<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render source creation in Svelte with live translated fields and draft retention. -->
<script lang="ts">
  import type { SourceInfo } from '@gladoffice/docx-engine'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { createReferenceSource } from '../renderer/references-actions'
  import { SOURCE_TYPES } from './references-props'
  import Dialog from './Dialog.svelte'
  let {
    sources,
    lang,
    disabled,
    onAdd,
    onClose,
    returnFocus,
  }: {
    sources: SourceInfo[]
    lang: Lang
    disabled: boolean
    onAdd(source: SourceInfo): void
    onClose(): void
    returnFocus: HTMLElement | null
  } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  let values = $state({ type: 'Book', author: '', title: '', year: '', publisher: '', url: '' })
  const publisherKey = $derived(
    values.type === 'JournalArticle'
      ? 'ribbonSourceJournalName'
      : values.type === 'InternetSite'
        ? 'ribbonSourceSiteName'
        : 'ribbonSourcePublisher',
  )
  function submit() {
    if (disabled) return
    const source = createReferenceSource(sources, values)
    if (source) onAdd(source)
  }
</script>

<Dialog label={t('ribbonSourceCreateTitle')} {onClose} {returnFocus}>
  <label
    >{t('ribbonSourceType')}<select
      aria-label={t('ribbonSourceType')}
      bind:value={values.type}
      {disabled}
      >{#each SOURCE_TYPES as source (source.key)}<option value={source.key}
          >{t(source.nameKey)}</option
        >{/each}</select
    ></label
  >
  <label
    >{t('ribbonSourceAuthor')}<input
      aria-label={t('ribbonSourceAuthor')}
      bind:value={values.author}
      {disabled}
      placeholder={t('ribbonSourceAuthorPh')}
    /></label
  >
  <label
    >{t('ribbonSourceTitle')}<input
      aria-label={t('ribbonSourceTitle')}
      bind:value={values.title}
      {disabled}
      placeholder={t('ribbonSourceTitlePh')}
    /></label
  >
  <label
    >{t('ribbonSourceYear')}<input
      aria-label={t('ribbonSourceYear')}
      bind:value={values.year}
      {disabled}
      placeholder="2026"
    /></label
  >
  <label
    >{t(publisherKey)}<input
      aria-label={t(publisherKey)}
      bind:value={values.publisher}
      {disabled}
    /></label
  >
  {#if values.type === 'InternetSite'}<label
      >{t('ribbonLinkAddress')}<input
        aria-label={t('ribbonLinkAddress')}
        bind:value={values.url}
        {disabled}
        placeholder="https://…"
      /></label
    >{/if}
  <div class="modal-actions">
    <button class="btn-ghost" onclick={onClose}>{t('ribbonCancel')}</button><button
      class="btn-primary"
      disabled={disabled || !values.title.trim()}
      onclick={submit}>{t('ribbonAdd')}</button
    >
  </div>
</Dialog>
