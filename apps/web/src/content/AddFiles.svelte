<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { inputFiles } from '@gladoffice/platform/browser'
  import type { Collection, Field } from '@gladoffice/site-content/config'
  import { isData, type Data } from '@gladoffice/site-content/data'
  import { languageOf, type Left } from '@gladoffice/site-content/import'
  import { placesOf, takesFiles } from '@gladoffice/site-content/places'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { ArrowLeft, ChevronRight, FileText, FileUp, Plus, X } from 'lucide'
  import { untrack } from 'svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import { handed } from '../lib/handed-article.svelte'
  import { notify } from '../lib/notices.svelte'
  import { Adding, type AddedFile } from './add-files.svelte'
  import FieldInput from './FieldInput.svelte'
  import { addressOf, ARTICLE_FILES, type Site } from './site.svelte'
  import { t } from './strings'

  /** Files and a document of Docs on their way to be articles (docs/spec/site-content.md, 12) */
  let {
    site,
    collection,
  }: {
    site: Site
    /** none while the person has to choose it */
    collection: Collection | undefined
  } = $props()

  const targets = untrack(() => site.contents.filter(takesFiles))
  const addressIn = ({ name }: Collection) => addressOf({ ...site.place, at: name, add: '1' })
  const places = $derived(collection && placesOf(collection))
  const { locales } = $derived(collection ?? { locales: undefined })
  let adding = $state.raw<Adding>()

  $effect(() => {
    if (!collection) {
      if (targets.length === 1) location.replace(addressIn(targets[0]!))
      return
    }
    const own = collection
    untrack(() => {
      const known = site.adding?.collection === own ? site.adding : undefined
      adding = site.adding = known ?? new Adding(site, own)
      void known?.resume()
      const { file } = handed
      handed.file = undefined
      if (file) void adding.add([file], true)
      const { chosen } = site
      site.chosen = []
      if (chosen.length) void adding.add(chosen)
    })
    return () => {
      const { leaving } = site
      if (adding) site.leaving = Promise.all([leaving, adding.leave()]).then(() => {})
    }
  })

  const rows = $derived(adding?.rows ?? [])
  const ready = $derived(rows.filter(({ state }) => state === 'ready'))
  const placed = $derived(adding?.places())
  const open = $derived(
    ready.filter((row) => !placed?.get(row.key)?.over && adding!.missing(row).length),
  )
  const count = $derived(ready.length - open.length)
  $effect(() => adding?.lapse())
  const busy = $derived(!!adding && (adding.saving || adding.reading || !count))
  const list = $derived(addressOf({ ...site.place, at: collection?.name }))

  async function choose() {
    const files = await inputFiles({ accept: ARTICLE_FILES, multiple: true })
    if (files.length) void adding?.add(files)
  }

  async function save(draft: boolean) {
    const done = await adding?.save(draft)
    if (!done) return
    const { repository } = site.place
    const see = {
      label: () => t('seeCommit'),
      href: `https://github.com/${repository}/commit/${done.commit}`,
    }
    const text = () => (draft ? t('draftsSaved', { n: done.count }) : t('saved'))
    notify(text, false, ...(done.commit ? [see] : []))
    if (!adding?.rows.length) location.hash = list
  }

  const sentence = (left: Left[]) =>
    new Intl.ListFormat(currentLang(), { type: 'conjunction' }).format(
      left.map(({ what, names }) => t(`left_${what}`, { names: names?.join(', ') ?? '' })),
    )
  /** an article that is replaced has its own values, and is asked only for what it lacks itself */
  const fieldsOf = ({ asks, form }: AddedFile, isReplaced?: boolean) =>
    collection!.fields.filter(
      ({ name }) =>
        name !== places!.title?.name &&
        name !== places!.date?.name &&
        (isReplaced
          ? form!.problems.some(({ at }) => at.split(/[.[]/)[0] === name)
          : asks.includes(name)),
    )
</script>

{#snippet one(row: AddedFile, field: Field)}
  {@const form = row.form!}
  {@const own = (form.values as Data)[field.name]}
  {#if field.localized && locales?.scheme === 'fields'}
    {@const code = row.language ?? locales.default}
    <FieldInput
      {form}
      {field}
      value={isData(own) ? own[code] : undefined}
      at="{field.name}.{code}"
      onchange={(value) => form.change(field.name, { ...(isData(own) ? own : {}), [code]: value })}
    />
  {:else}
    <FieldInput
      {form}
      {field}
      value={own}
      at={field.name}
      onchange={(value) => form.change(field.name, value)}
    />
  {/if}
{/snippet}

<!-- the page may go at any moment: what was typed is written -->
<svelte:document onvisibilitychange={() => document.hidden && void adding?.leave()} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="files"
  data-content-adding
  ondragover={(event) => event.dataTransfer?.types.includes('Files') && event.preventDefault()}
  ondrop={(event) => {
    const given = [...(event.dataTransfer?.files ?? [])]
    if (!given.length) return
    event.preventDefault()
    void adding?.add(given)
  }}
>
  {#if !collection}
    <h1 tabindex="-1">
      {targets.length ? t('whereTo', { name: handed.file?.name ?? '' }) : t('noPlace')}
    </h1>
    <ul class="targets">
      {#each targets as each (each.name)}
        <li>
          <a href={addressIn(each)} data-content-target
            ><Icon icon={FileText} size={18} strokeWidth={1.75} />{each.label}<Icon
              icon={ChevronRight}
              size={18}
            /></a
          >
        </li>
      {/each}
    </ul>
  {:else}
    <a
      class="button quiet back"
      href={list}
      aria-label={t('backTo', { name: collection.label })}
      data-content-back><Icon icon={ArrowLeft} size={18} />{collection.label}</a
    >
    <header>
      <h1 tabindex="-1">{t('addFilesTitle')}</h1>
      {#if rows.length}
        <button type="button" class="button" onclick={() => void choose()} data-content-choose-files
          ><Icon icon={Plus} size={18} />{t('chooseFiles')}</button
        >
      {/if}
    </header>

    {#if !rows.length}
      <div class="empty">
        <Icon icon={FileUp} size={32} strokeWidth={1.5} />
        <p>{t('addFilesAbout')}</p>
        <button
          type="button"
          class="button primary"
          onclick={() => void choose()}
          data-content-choose-files>{t('chooseFiles')}</button
        >
      </div>
    {:else}
      <ul class="rows">
        {#each rows as row (row.key)}
          {@const place = placed?.get(row.key)}
          <li data-content-added={row.state}>
            <div class="head">
              <Icon icon={FileText} size={18} strokeWidth={1.75} />
              <span class="name"
                ><bdi>{row.name}</bdi>{#if place}<span class="note" data-content-added-path
                    ><bdi>{place.path}</bdi></span
                  >{/if}</span
              >
              {#if row.form}
                <a
                  class="button quiet"
                  href={addressOf({
                    ...site.place,
                    at: collection.name,
                    entry: '',
                    draft: row.key,
                  })}
                  data-content-added-open>{t('open')}</a
                >
              {/if}
              {#if row.state === 'ready' || row.state === 'failed'}
                <button
                  type="button"
                  class="button quiet icon"
                  aria-label={t('removeWord', { word: row.name })}
                  title={t('removeItem')}
                  disabled={adding!.saving}
                  onclick={() => adding!.remove(row)}
                  data-content-added-remove><Icon icon={X} size={18} /></button
                >
              {/if}
            </div>
            {#if row.state === 'failed'}
              <p class="failure" role="alert">{row.reason}</p>
            {:else if !row.form}
              <p class="note" role="status">
                {t(row.state === 'reading' ? 'readingFile' : 'waiting')}
              </p>
            {:else}
              <div class="fields">
                {#if places!.title}<div class="wide">{@render one(row, places!.title)}</div>{/if}
                {#if places!.date && !place?.over}{@render one(row, places!.date)}{/if}
                {#if locales?.place}
                  <div class="field">
                    <span class="label" id="{row.key}-language">{t('language')}</span>
                    <Select
                      labelledby="{row.key}-language"
                      value={languageOf(collection, row.form.values, row.language) ??
                        locales.default}
                      options={locales.codes.map(({ code, label }) => ({ value: code, label }))}
                      onchange={(event) => adding!.speak(row, event.currentTarget.value)}
                    />
                  </div>
                {/if}
                {#each fieldsOf(row, place?.over) as field (field.name)}{@render one(
                    row,
                    field,
                  )}{/each}
              </div>
              {#if place?.there}
                <div class="taken" role="group" aria-labelledby="{row.key}-taken">
                  <p id="{row.key}-taken">{t('nameTaken', { file: place.there })}</p>
                  <label
                    ><input
                      type="radio"
                      name="{row.key}-replace"
                      checked={!place.over}
                      onchange={() => adding!.replace(row, undefined)}
                    />{t('keepBoth')}</label
                  >
                  <label
                    ><input
                      type="radio"
                      name="{row.key}-replace"
                      checked={place.over}
                      onchange={() => adding!.replace(row, place.there)}
                      data-content-replace
                    />{t('replaceIt')}</label
                  >
                  {#if place.over}<p class="note">{t('replaceNote')}</p>{/if}
                </div>
              {/if}
              {#if row.left.length}
                <p class="note" data-content-left>{t('leftOut', { what: sentence(row.left) })}</p>
              {/if}
            {/if}
          </li>
        {/each}
      </ul>

      <footer>
        {#if places!.draft}
          <button
            type="button"
            class="button primary"
            disabled={busy}
            onclick={() => void save(true)}
            data-content-save-drafts>{t('saveDrafts', { n: count })}</button
          >
        {/if}
        <button
          type="button"
          class="button"
          class:primary={!places!.draft}
          disabled={busy}
          onclick={() => void save(false)}
          data-content-publish-all>{t('publishArticles', { n: count })}</button
        >
        <p class="note" role="status">
          {#if adding!.saving}{t('saving')}
          {:else if adding!.reading}{t('reading', {
              done: rows.filter(({ state }) => state === 'ready' || state === 'failed').length,
              total: rows.length,
            })}
          {:else if open.length}{t('needAnswers', { n: open.length })}
          {:else if places!.draft && site.content.open}{t('draftsArePublic')}{/if}
        </p>
      </footer>
    {/if}
  {/if}
</div>

<style>
  .files {
    box-sizing: border-box;
    max-width: 860px;
    min-height: 100%;
    margin: 0 auto;
    padding: 28px 48px 0;
  }
  .back {
    margin-inline-start: -14px;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    margin: var(--space-3) 0 var(--space-6);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-5);
    padding: 64px var(--space-6);
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-lg);
    color: var(--text-secondary);
    text-align: center;
  }
  .empty p {
    max-width: 46ch;
    margin: 0;
  }
  .rows {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
  }
  .rows > li {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-4) var(--space-5) var(--space-5);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }
  .rows p {
    margin: 0;
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 36px;
    margin-inline-end: -8px;
  }
  .head > :global(svg) {
    flex: none;
    color: var(--text-secondary);
  }
  .name {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: baseline;
    column-gap: var(--space-4);
    min-width: 0;
    font-weight: 500;
    overflow-wrap: anywhere;
  }
  .name .note {
    font-weight: 400;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    align-items: start;
    gap: var(--space-4) var(--space-5);
  }
  .wide {
    grid-column: 1 / -1;
  }
  .taken {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-5);
    padding: var(--space-4);
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }
  .taken p {
    flex-basis: 100%;
    overflow-wrap: anywhere;
  }
  .taken label {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  footer {
    position: sticky;
    bottom: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-4);
    margin-top: var(--space-6);
    padding: var(--space-5) 0;
    border-top: 1px solid var(--border);
    background: var(--surface);
  }
  footer .note {
    flex: 1;
    min-width: 200px;
  }
  .targets {
    margin-top: var(--space-6);
  }
  .targets li + li {
    border-top: 1px solid var(--border);
  }
  .targets a {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: 14px var(--space-4);
    border-radius: var(--radius-lg);
    color: inherit;
    font-weight: 500;
    text-decoration: none;
  }
  .targets a:hover {
    background: var(--hover);
  }
  .targets a > :global(svg:last-child) {
    margin-inline-start: auto;
    color: var(--text-secondary);
  }
  .targets a > :global(svg:last-child:dir(rtl)),
  .back > :global(svg:dir(rtl)) {
    scale: -1 1;
  }
  @media (max-width: 760px) {
    .files {
      padding: var(--space-5) var(--space-5) 0;
    }
    .rows > li {
      padding-inline: var(--space-4);
    }
    footer .button {
      flex: 1;
    }
    footer .note {
      flex-basis: 100%;
    }
  }
</style>
