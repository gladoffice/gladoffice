<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Document properties › Info (docs/spec/document-info.md, Editors): the rows of the Info
     section in every host's DocumentPropertiesDialog, the common metadata and, for Office
     kinds, subject, category and company. The host names Title, Keywords, Subject, Category
     and Company in its own words; every other word is the shared dictionary
     (doc-info-strings). Every edit gives back the whole Info as it now stands. -->
<script lang="ts">
  import {
    AUTHOR_ROLES,
    METADATA_LIMITS,
    isStrictLanguageTag,
    isSpdxExpression,
    joinList,
    splitKeywords,
    writableText,
  } from '@gladoffice/gladformat/metadata'
  import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
  import { docInfoText } from '../doc-info-strings/index.svelte'
  import Select from './Select.svelte'
  import type { en } from '../doc-info-strings/locales/en'

  type HostLabel = 'title' | 'keywords' | 'subject' | 'category' | 'company'
  let {
    lang,
    labels,
    office = false,
    basic = false,
    values,
    onChange,
  }: {
    /** the UI language */
    lang: string
    /** the host's own words for these fields */
    labels: Readonly<Record<HostLabel, string>>
    /** Docs, Sheets and decks: subject, category and company too */
    office?: boolean
    /** a PDF: authors without roles, one language, no license or source */
    basic?: boolean
    /** the Info the dialog opens with */
    values: Readonly<DocInfo>
    /** every edit: the Info as it now stands (a field in error keeps its opening value) */
    onChange: (info: DocInfo) => void
  } = $props()

  const t = (key: keyof typeof en) => docInfoText(lang, key)
  const ROLE_KEYS: Record<(typeof AUTHOR_ROLES)[number], keyof typeof en> = {
    author: 'roleAuthor',
    composer: 'roleComposer',
    lyricist: 'roleLyricist',
    arranger: 'roleArranger',
    artist: 'roleArtist',
    editor: 'roleEditor',
    translator: 'roleTranslator',
    illustrator: 'roleIllustrator',
  }
  const KNOWN_ROLES = new Set<string>(AUTHOR_ROLES)

  const uid = $props.id()
  // the fields as edited; filled once, from the values the dialog opened with
  // svelte-ignore state_referenced_locally
  const opened = values
  const openedKeywords = joinList(opened.keywords ?? [])
  const text = $state({
    title: opened.title ?? '',
    description: opened.description ?? '',
    keywords: openedKeywords,
    language: (opened.language ?? []).join(', '),
    license: opened.license ?? '',
    licenseText: opened.licenseText ?? '',
    source: opened.source ?? '',
    subject: opened.subject ?? '',
    category: opened.category ?? '',
    company: opened.company ?? '',
  })
  const authors = $state(
    (opened.authors ?? []).map((a) => ({ name: a.name, role: a.role ?? 'author' })),
  )

  /** more entries, or a longer one, than the strict readers take (Common metadata) */
  const overLimit = (list: readonly string[]) =>
    list.length > METADATA_LIMITS.items || list.some((s) => s.length > METADATA_LIMITS.text)
  const tags = $derived(
    text.language
      .split(/[\s,]+/)
      .filter(Boolean)
      .slice(0, basic ? 1 : undefined),
  )
  // full-width separators are a typist's; one read from a file may be part of a keyword
  const keywordList = $derived(splitKeywords(text.keywords.replace(/[，；、]/g, ';')))
  const languageError = $derived(!tags.every(isStrictLanguageTag) || overLimit(tags))
  const keywordsError = $derived(text.keywords !== openedKeywords && overLimit(keywordList))
  const licenseError = $derived(
    !!text.license.trim() &&
      (!isSpdxExpression(text.license) || text.license.trim().length > METADATA_LIMITS.text),
  )

  // characters XML cannot hold (pasted from a PDF, say) are dropped: no file can store them;
  // a value of spaces only is none, or every format would write an empty title or byline
  const w = (s: string) => {
    const v = writableText(s)
    return v.trim() ? v : ''
  }
  function info(): DocInfo {
    // an unedited field keeps keywords that hold a comma
    const keywords = (
      text.keywords === openedKeywords || keywordsError ? opened.keywords : keywordList
    )
      ?.map(w)
      .filter(Boolean)
    // a license of spaces only is none (a strict reader refuses it)
    const license = licenseError ? opened.license : text.license.trim()
    const language = languageError ? opened.language : tags
    return {
      ...opened,
      title: w(text.title),
      description: w(text.description),
      ...(keywords ? { keywords } : {}),
      authors: authors
        .map((a) => ({ name: w(a.name), role: a.role }))
        .filter((a) => a.name)
        .map((a) => (a.role === 'author' ? { name: a.name } : { name: a.name, role: a.role })),
      ...(license === undefined ? {} : { license }),
      licenseText: w(text.licenseText),
      source: w(text.source),
      ...(language ? { language } : {}),
      ...(office
        ? { subject: w(text.subject), category: w(text.category), company: w(text.company) }
        : {}),
    }
  }
  const changed = () => onChange(info())

  function addAuthor(): void {
    if (authors.length >= METADATA_LIMITS.items) return
    authors.push({ name: '', role: 'author' })
    changed()
  }
  function removeAuthor(n: number): void {
    authors.splice(n, 1)
    changed()
  }
  /** what was typed, as it is stored: the keywords joined with "; ", the tags with ", " */
  function tidyKeywords(): void {
    if (text.keywords !== openedKeywords && !keywordsError) text.keywords = joinList(keywordList)
  }
  function tidyLanguage(): void {
    if (!languageError) text.language = tags.join(', ')
  }
</script>

{#snippet line(id: 'title' | 'source' | 'subject' | 'category' | 'company', label: string)}
  <label for="{uid}-{id}">{label}</label>
  <input
    id="{uid}-{id}"
    type="text"
    data-field={id}
    maxlength={METADATA_LIMITS.text}
    bind:value={text[id]}
    oninput={changed}
  />
{/snippet}

{#snippet area(id: 'description' | 'licenseText', label: string)}
  <label for="{uid}-{id}">{label}</label>
  <textarea
    id="{uid}-{id}"
    data-field={id}
    rows="3"
    maxlength={METADATA_LIMITS.long}
    bind:value={text[id]}
    oninput={changed}></textarea>
{/snippet}

<div class="doc-info-fields">
  {@render line('title', labels.title)}

  <span id="{uid}-authors" class="doc-info-group-label">{t('authors')}</span>
  <div class="doc-info-authors" role="group" aria-labelledby="{uid}-authors" data-field="authors">
    {#each authors as author, n (author)}
      <div class="doc-info-author" class:basic>
        <input
          type="text"
          aria-label={t('authorName')}
          data-author-name
          maxlength={METADATA_LIMITS.text}
          bind:value={author.name}
          oninput={changed}
        />
        {#if !basic}
          <Select
            aria-label={t('authorRole')}
            data-author-role=""
            bind:value={author.role}
            options={[
              ...AUTHOR_ROLES.map((role) => ({ value: role as string, label: t(ROLE_KEYS[role]) })),
              // a role this version does not name: kept as it is
              ...(KNOWN_ROLES.has(author.role) ? [] : [{ value: author.role, label: author.role }]),
            ]}
            onchange={changed}
          />
        {/if}
        <button type="button" data-author-remove onclick={() => removeAuthor(n)}>
          {t('removeAuthor')}
        </button>
      </div>
    {/each}
    <button
      type="button"
      class="doc-info-add"
      data-author-add
      disabled={authors.length >= METADATA_LIMITS.items}
      onclick={addAuthor}
    >
      {t('addAuthor')}
    </button>
  </div>

  {@render area('description', t('description'))}

  <label for="{uid}-keywords">{labels.keywords}</label>
  <div class="doc-info-checked">
    <input
      id="{uid}-keywords"
      type="text"
      data-field="keywords"
      aria-invalid={keywordsError}
      aria-describedby={keywordsError ? `${uid}-keywords-error` : undefined}
      bind:value={text.keywords}
      oninput={changed}
      onchange={tidyKeywords}
    />
    {#if keywordsError}
      <p id="{uid}-keywords-error" class="doc-info-error" role="alert">{t('limitError')}</p>
    {/if}
  </div>

  <label for="{uid}-language">{t('language')}</label>
  <div class="doc-info-checked">
    <input
      id="{uid}-language"
      type="text"
      data-field="language"
      aria-invalid={languageError}
      aria-describedby={languageError ? `${uid}-language-error` : undefined}
      bind:value={text.language}
      oninput={changed}
      onchange={tidyLanguage}
    />
    {#if languageError}
      <p id="{uid}-language-error" class="doc-info-error" role="alert">
        {t(tags.every(isStrictLanguageTag) ? 'limitError' : 'languageError')}
      </p>
    {/if}
  </div>

  {#if !basic}
    <label for="{uid}-license">{t('license')}</label>
    <div class="doc-info-checked">
      <input
        id="{uid}-license"
        type="text"
        data-field="license"
        maxlength={METADATA_LIMITS.text}
        aria-invalid={licenseError}
        aria-describedby={licenseError ? `${uid}-license-error` : undefined}
        bind:value={text.license}
        oninput={changed}
      />
      {#if licenseError}
        <p id="{uid}-license-error" class="doc-info-error" role="alert">{t('licenseError')}</p>
      {/if}
    </div>

    {@render area('licenseText', t('licenseText'))}
    {@render line('source', t('source'))}
  {/if}

  {#if office}
    {@render line('subject', labels.subject)}
    {@render line('category', labels.category)}
    {@render line('company', labels.company)}
  {/if}
</div>

<style>
  .doc-info-fields {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    align-items: center;
    gap: var(--space-2) var(--space-3);
  }
  .doc-info-fields textarea {
    resize: vertical;
    align-self: stretch;
  }
  .doc-info-fields label:has(+ textarea),
  .doc-info-group-label {
    align-self: start;
    padding-top: var(--space-1);
  }
  .doc-info-authors,
  .doc-info-checked {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
  }
  .doc-info-author {
    display: grid;
    grid-template-columns: minmax(0, 1fr) max-content max-content;
    gap: var(--space-1);
  }
  .doc-info-author.basic {
    grid-template-columns: minmax(0, 1fr) max-content;
  }
  .doc-info-add {
    align-self: start;
  }
  .doc-info-fields button {
    cursor: pointer;
  }
  .doc-info-error {
    margin: 0;
    color: var(--danger);
    font-size: var(--text-sm);
  }
</style>
