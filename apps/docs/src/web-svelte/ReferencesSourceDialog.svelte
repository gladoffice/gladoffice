<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { SourceInfo } from '@gladoffice/docx-engine'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { createReferenceSource } from '../renderer/references-actions'
  import { SOURCE_TYPES } from './references-props'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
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

<Dialog {lang} label={t('ribbonSourceCreateTitle')} {onClose} {returnFocus}>
  <div class="select-field">
    {t('ribbonSourceType')}<Select
      label={t('ribbonSourceType')}
      bind:value={values.type}
      {disabled}
      options={SOURCE_TYPES.map((source) => ({ value: source.key, label: t(source.nameKey) }))}
    />
  </div>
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
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{t('ribbonCancel')}</button><button
      class="gladoffice-dialog-primary"
      disabled={disabled || !values.title.trim()}
      onclick={submit}>{t('ribbonAdd')}</button
    >
  </div>
</Dialog>
