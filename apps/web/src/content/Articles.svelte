<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { inputFiles } from '@gladoffice/platform/browser'
  import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
  import type { Collection } from '@gladoffice/site-content/config'
  import type { Draft } from '@gladoffice/site-content/drafts'
  import { dateFormat, readDate } from '@gladoffice/site-content/entry'
  import {
    entriesIn,
    localeOf,
    newEntryPath,
    pathInLocale,
    primaryField,
    shownValue,
  } from '@gladoffice/site-content/files'
  import {
    columnsOf,
    listedFile,
    rowsOf,
    searchRows,
    sortRows,
    type Row,
  } from '@gladoffice/site-content/list'
  import { isArticles, placesOf, takesFiles } from '@gladoffice/site-content/places'
  import { inView } from '@gladoffice/ui/in-view'
  import { keepFocus } from '@gladoffice/ui/keep-focus'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import MenuButton from '@gladoffice/ui/svelte/MenuButton.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { Ellipsis, FileUp, Plus, Rows3, Search, Table2 } from 'lucide'
  import { tick, untrack } from 'svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import { askConfirm, askText } from '../lib/dialogs.svelte'
  import { notify } from '../lib/notices.svelte'
  import { addressOf, ARTICLE_FILES, draftPlace, sayFailure, type Site } from './site.svelte'
  import { stateNames, t, type EntryState } from './strings'
  import Thumbnail from './Thumbnail.svelte'

  /** The articles of a collection, as comfortable rows or as a table (docs/spec/site-content.md, 1, B) */
  let { site, collection }: { site: Site; collection: Collection } = $props()

  const TABLE = 'gladoffice.content.table'
  let dense = $state(readLocalPref(TABLE) === 'true')
  let width = $state(1000)
  const table = $derived(dense && width > 760)
  function show(asTable: boolean) {
    dense = asTable
    writeLocalPref(TABLE, String(asTable))
  }

  // Back from an article finds the list as it was
  const was = untrack(() => (site.list?.name === collection.name ? site.list : undefined))
  let query = $state(was?.query ?? '')
  let only = $state<'all' | 'live' | 'draft' | 'changed'>(was?.only ?? 'all')
  let by = $state(untrack(() => (was ?? collection.view).by))
  let descending = $state(untrack(() => (was ?? collection.view).descending))
  $effect(() => {
    site.list = { name: collection.name, query, only, by, descending }
  })

  const places = $derived(placesOf(collection))
  const takes = $derived(takesFiles(collection))
  const articles = $derived(isArticles(collection))
  const columns = $derived(columnsOf(collection).filter((path) => path !== places.draft?.name))
  const entries = $derived(entriesIn(collection, site.content.paths()))
  const files = $derived(entries.map((entry) => listedFile(collection, entry)))
  const rows = $derived(rowsOf(collection, entries, (path) => site.content.textAt(path)))

  let drafts = $state.raw<Draft[]>([])
  $effect(() => {
    void site.drafted.size
    let gone = false
    void site.leaving
      .then(() => site.drafts.all())
      .catch(() => [])
      .then((found) => {
        if (!gone) drafts = found.sort((a, b) => b.at - a.at)
      })
    return () => (gone = true)
  })

  interface Shown extends Row {
    key: string
    href: string
    state: EntryState
    remove?: () => void
  }
  const text = (values: unknown, name: string | undefined) => {
    const value = name && shownValue(values, name, collection)
    return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
  }
  /** every draft of the collection that no row of a file stands for */
  const fresh = $derived.by(() => {
    const listed = new Set(rows.flatMap(({ path }) => ownPaths(path)))
    return drafts.flatMap((each): Shown[] => {
      const { path, kind, more } = draftPlace(each)
      const its = path ? entriesIn(collection, [path]).length : kind === `new:${collection.name}`
      if (!its || listed.has(path)) return []
      if (path) listed.add(path)
      const name = path ? path.split('/').pop()! : t('untitled')
      return [
        {
          key: each.entry,
          path,
          locales: {},
          values: each.values,
          title: text(each.values, primaryField(collection)) || name,
          href: address(path, more),
          state: 'new',
          remove: () => site.draftsFor(path || each.entry).forEach((name) => site.forget(name)),
        },
      ]
    })
  })
  const saved = $derived(
    rows.map((row, i): Shown => {
      const draft = shownValue(row.values, places.draft?.name ?? '', collection) === true
      const changed = ownPaths(row.path).some((path) => site.draftsFor(path).length)
      const state = draft ? 'draft' : changed ? 'changed' : row.values ? 'live' : 'unread'
      return { ...row, key: row.path, href: address(files[i]!), state }
    }),
  )
  const kept = (own: Shown) =>
    only === 'all' || own.state === only || (only === 'changed' && own.state === 'new')
  const shown = $derived([
    ...(searchRows(fresh, query, collection) as Shown[]).filter(kept),
    ...(
      sortRows(
        searchRows(saved, query, collection),
        collection,
        by,
        descending,
        currentLang(),
      ) as Shown[]
    ).filter((row) => kept(row) && !coming(row)),
  ])
  const read = $derived(files.filter((path) => site.content.textAt(path) !== undefined).length)
  let reading = $state(true)
  const coming = (row: Row) =>
    reading && site.content.textAt(listedFile(collection, row)) === undefined
  const bones = $derived(reading ? Math.min(files.length - read, 8) : 0)
  /** rows that are drawn; more as the end comes near */
  let drawn = $state(200)
  $effect(() => {
    site
      .refresh()
      .then(() => site.load(files))
      .catch(sayFailure)
      .finally(() => {
        reading = false
        // only now the rows have their order: one that moves loses the focus
        setTimeout(() => void toLeft())
      })
  })
  let element = $state<HTMLElement>()
  /** from the heading back to the row that was left, unless the person is elsewhere already */
  async function toLeft() {
    // the list itself was left while it loaded
    if (!element) return
    const { left } = site
    site.left = undefined
    if (!left || !document.activeElement?.matches('h1, body')) return
    drawn = Math.max(drawn, shown.findIndex(({ href }) => href === address(left)) + 1)
    await focusRow(address(left))
  }
  /** a row that is there, where the focus went with what had it */
  async function focusRow(href: string | undefined) {
    await tick()
    if (!document.activeElement?.matches('h1, body')) return
    const links = [...(element?.querySelectorAll<HTMLElement>('[data-content-row]') ?? [])]
    const link = links.find((each) => each.getAttribute('href') === href)
    ;(link ?? element?.querySelector('h1'))?.focus()
  }

  function address(entry: string, more: { from?: string | undefined; draft?: string } = {}) {
    return addressOf({ ...site.place, at: collection.name, entry, ...more })
  }
  const label = (path: string) => collection.fields.find(({ name }) => name === path)?.label || path
  /** its file in each language, there or not: a draft may be the first of one */
  function ownPaths(path: string): string[] {
    return collection.locales?.place
      ? collection.locales.codes.map(({ code }) => pathInLocale(path, code, collection))
      : [path]
  }
  const languages = ({ locales }: Row) =>
    (collection.locales?.codes ?? []).filter(({ code }) => locales[code]).map((each) => each.label)

  function cell(row: Row, path: string): string {
    const value = shownValue(row.values, path, collection)
    const field = collection.fields.find(({ name }) => name === path)
    const format = field?.type === 'date' ? dateFormat(field) : undefined
    const iso = format && typeof value === 'string' ? readDate(value, format) : undefined
    if (iso)
      return new Intl.DateTimeFormat(currentLang(), {
        dateStyle: 'medium',
        timeZone: 'UTC',
      }).format(new Date(`${iso}Z`))
    if (typeof value === 'boolean') return t(value ? 'yes' : 'no')
    if (Array.isArray(value)) return value.filter((each) => typeof each !== 'object').join(', ')
    return typeof value === 'object' ? '' : String(value ?? '')
  }

  function sort(column: string | undefined) {
    descending = by === column && !descending
    by = column
  }
  const order = $derived(
    by === undefined ? 'title' : by === places.date?.name ? (descending ? 'new' : 'old') : 'own',
  )
  function setOrder(value: string) {
    by = value === 'title' ? undefined : places.date?.name
    descending = value === 'new'
  }

  const seen = (path: string) => ({ path, base: site.content.shaOf(path) })
  async function remove(row: Row) {
    // the files that were seen, whatever comes while the question stands
    const own = Object.values(row.locales)
    const changes = (own.length ? own : [row.path]).map(seen)
    const message = t('removeAsk', { title: row.title })
    if (!(await askConfirm({ message, confirm: t('removeConfirm') }))) return
    const at = shown.findIndex(({ path }) => path === row.path)
    const next = shown[at + 1] ?? shown[at - 1]
    try {
      await site.save(changes, `Delete ${row.path}`)
      for (const draft of ownPaths(row.path).flatMap((path) => site.draftsFor(path)))
        site.forget(draft)
      notify(() => t('removed', { title: row.title }), false)
      await focusRow(next?.href)
    } catch (error) {
      sayFailure(error, row.title)
    }
  }

  async function rename(row: Row) {
    const [folder, file] = [
      row.path.slice(0, row.path.lastIndexOf('/') + 1),
      row.path.split('/').pop()!,
    ]
    const languages = Object.entries(row.locales)
    const olds = (languages.length ? languages : [['', row.path]]).map(
      ([code, path]) => [code!, seen(path!)] as const,
    )
    const stem = file.replace(/\.[^.]*$/, '')
    const name = await askText({
      title: t('renameTitle'),
      label: t('fileName'),
      value: stem,
      confirm: t('renameConfirm'),
    })
    if (!name?.trim() || name === stem) return
    try {
      // its own name is free for it, in another letter case too
      const own = [row.path, ...Object.values(row.locales)]
      const paths = site.content.paths().filter((path) => !own.includes(path))
      const made = localeOf(newEntryPath(collection, row.values, '', paths, name), collection).path
      const to = folder + made.split('/').pop()!
      if (to === row.path) return
      const changes = olds.map(async ([code, old]) => {
        const path = code ? pathInLocale(to, code, collection) : to
        // one that is gone is a conflict of `old`
        return [old, { path, content: (await site.content.read(old.path))?.text ?? '' }]
      })
      await site.save((await Promise.all(changes)).flat(), `Rename ${row.path} to ${to}`)
      const now = ownPaths(to)
      for (const [i, from] of ownPaths(row.path).entries()) await site.rename(from, now[i]!)
      await focusRow(shown.find(({ path }) => path === to)?.href)
    } catch (error) {
      sayFailure(error, row.title)
    }
  }

  function addFiles(files: File[]) {
    if (!files.length) return
    site.chosen = files
    location.hash = addressOf({ ...site.place, at: collection.name, add: '1' })
  }
  const chooseFiles = async () =>
    addFiles(await inputFiles({ accept: ARTICLE_FILES, multiple: true }))

  const newOne = (from?: string) => address('', { from, draft: crypto.randomUUID() })
  function actions(row: Shown) {
    const file = listedFile(collection, row)
    const { may } = collection
    const go = { label: t('open'), run: () => (location.hash = row.href) }
    if (row.remove) return [go, { label: t('discardDraft'), run: row.remove }]
    return [
      go,
      ...(may.create ? [{ label: t('duplicate'), run: () => (location.hash = newOne(file)) }] : []),
      ...(may.rename ? [{ label: t('rename'), run: () => void rename(row) }] : []),
      ...(may.delete
        ? [
            {
              label: t('remove'),
              run: () => void remove(row),
              attrs: { 'data-content-delete': '' },
            },
          ]
        : []),
      {
        label: t('onGithub'),
        run: () => void open(site.onGithub(file), '_blank', 'noopener'),
      },
    ]
  }
</script>

<svelte:window bind:innerWidth={width} />

{#snippet head(column: string | undefined, name: string)}
  <th scope="col" aria-sort={by === column ? (descending ? 'descending' : 'ascending') : undefined}>
    <button type="button" onclick={() => sort(column)}
      >{name}<span aria-hidden="true">{by === column ? (descending ? ' ↓' : ' ↑') : ''}</span
      ></button
    >
  </th>
{/snippet}
{#snippet link(row: Shown)}
  <a href={row.href} data-content-row><bdi>{row.title}</bdi></a>
{/snippet}
{#snippet state(own: EntryState)}
  <span class="state {own}" data-content-row-state={own}>{t(stateNames[own])}</span>
{/snippet}
{#snippet menu(row: Shown)}
  <MenuButton
    label={t('actionsFor', { title: row.title })}
    icon={Ellipsis}
    className="button quiet icon"
    items={actions(row)}
  />
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="list"
  bind:this={element}
  {@attach (node) => keepFocus(node)}
  ondragover={(event) =>
    takes && event.dataTransfer?.types.includes('Files') && event.preventDefault()}
  ondrop={(event) => {
    const files = [...(event.dataTransfer?.files ?? [])]
    if (!takes || !files.length) return
    event.preventDefault()
    addFiles(files)
  }}
>
  <header>
    <h1 tabindex="-1">{collection.label}</h1>
    {#if collection.may.create}
      <div class="make">
        {#if takes}
          <button
            type="button"
            class="button"
            onclick={() => void chooseFiles()}
            data-content-add-files><Icon icon={FileUp} size={18} />{t('addFromFiles')}</button
          >
        {/if}
        <a class="button primary" href={newOne()} data-content-new
          ><Icon icon={Plus} size={18} />{t(articles ? 'newArticle' : 'add')}</a
        >
      </div>
    {/if}
  </header>

  {#if entries.length || fresh.length}
    <div class="tools">
      <label class="search">
        <Icon icon={Search} size={17} />
        <input
          type="search"
          bind:value={query}
          placeholder={t('search')}
          aria-label={t('search')}
        />
      </label>
      <Select
        label={t('show')}
        value={only}
        options={[
          { value: 'all', label: t(articles ? 'allArticles' : 'all') },
          { value: 'live', label: t('published') },
          ...(places.draft ? [{ value: 'draft', label: t('drafts') }] : []),
          { value: 'changed', label: t('changed') },
        ]}
        onchange={(event) => (only = event.currentTarget.value as typeof only)}
      />
      <Select
        label={t('order')}
        value={order}
        options={[
          ...(places.date
            ? [
                { value: 'new', label: t('newestFirst') },
                { value: 'old', label: t('oldestFirst') },
              ]
            : []),
          { value: 'title', label: t('byTitle') },
          ...(order === 'own' ? [{ value: 'own', label: label(by!) }] : []),
        ]}
        onchange={(event) => setOrder(event.currentTarget.value)}
      />
      <div class="as" role="group" aria-label={t('viewAs')}>
        <button
          type="button"
          class="button quiet icon"
          aria-label={t('asRows')}
          title={t('asRows')}
          aria-pressed={!dense}
          onclick={() => show(false)}><Icon icon={Rows3} size={18} /></button
        >
        <button
          type="button"
          class="button quiet icon"
          aria-label={t('asTable')}
          title={t('asTable')}
          aria-pressed={dense}
          data-content-as-table
          onclick={() => show(true)}><Icon icon={Table2} size={18} /></button
        >
      </div>
    </div>
  {/if}
  <!-- there before its words, or they are not read -->
  <p class="visually-hidden" role="status">
    {#if reading && read < files.length}
      {t('reading', { done: read, total: files.length })}
    {:else if !shown.length && (entries.length || fresh.length)}
      {t('nothingFound')}
    {/if}
  </p>

  {#if table && shown.length}
    <table data-content-list>
      <thead>
        <tr>
          {@render head(undefined, t('entryTitle'))}
          {#each columns as column (column)}{@render head(column, label(column))}{/each}
          {#if collection.locales?.place}<th scope="col">{t('languages')}</th>{/if}
          <th scope="col">{t('state')}</th>
          <td></td>
        </tr>
      </thead>
      <tbody>
        {#each shown.slice(0, drawn) as row (row.key)}
          <tr>
            <th scope="row">{@render link(row)}</th>
            {#each columns as column (column)}<td
                data-date={collection.fields.find(({ name }) => name === column)?.type === 'date' ||
                  undefined}>{cell(row, column)}</td
              >{/each}
            {#if collection.locales?.place}<td>{languages(row).join(', ')}</td>{/if}
            <td>{@render state(row.state)}</td>
            <td>{@render menu(row)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else if shown.length || bones}
    <ul data-content-list aria-busy={bones > 0}>
      {#each shown.slice(0, drawn) as row (row.key)}
        {@const said = languages(row).join(', ')}
        <li>
          {#if places.cover}
            <span class="picture"
              ><Thumbnail {site} address={text(row.values, places.cover.name) || undefined} /></span
            >
          {/if}
          <div class="what">
            {@render link(row)}
            <span class="note"
              >{#if places.date}<bdi>{cell(row, places.date.name)}</bdi>{/if}{#if said}<span
                  class="languages">{said}</span
                >{/if}</span
            >
          </div>
          {@render state(row.state)}
          {@render menu(row)}
        </li>
      {/each}
      {#each { length: bones } as _, i (i)}
        <li class="coming" aria-hidden="true">
          {#if places.cover}<span class="picture"></span>{/if}
          <div class="what">
            <span class="bone" style:width="{58 - ((i * 13) % 30)}%"></span>
            <span class="bone small"></span>
          </div>
        </li>
      {/each}
    </ul>
  {:else if entries.length || fresh.length}
    <p>
      {t('nothingFound')}
      <button
        type="button"
        class="button"
        onclick={() => {
          query = ''
          only = 'all'
        }}>{t('showAll')}</button
      >
    </p>
  {:else}
    <div class="first">
      <h2>{t(articles ? 'firstArticle' : 'nothingYet')}</h2>
      {#if collection.may.create}<p>{t(articles ? 'firstArticleAbout' : 'nothingYetAbout')}</p>{/if}
    </div>
  {/if}
  {#if drawn < shown.length}
    <div {@attach inView(() => (drawn += 200), { rootMargin: '400px', repeat: true })}></div>
  {/if}
</div>

<style>
  .list {
    box-sizing: border-box;
    max-width: 1080px;
    margin: 0 auto;
    padding: 40px 48px;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
  }
  .make {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  .tools {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin: var(--space-6) 0 var(--space-5);
  }
  .tools > :global([role='combobox']) {
    flex: none;
    width: auto;
    min-width: 150px;
  }
  .as {
    display: flex;
    gap: 2px;
  }
  ul {
    margin: 0 calc(-1 * var(--space-4));
    padding: 0;
    list-style: none;
  }
  li {
    position: relative;
    display: flex;
    align-items: center;
    gap: 20px;
    padding: 14px var(--space-4);
    border-radius: var(--radius-lg);
  }
  li:not(.coming):hover {
    background: var(--hover);
  }
  .picture {
    flex: none;
    width: 104px;
    height: 70px;
    overflow: hidden;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
  }
  .what {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .what a {
    color: inherit;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.35;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  /* the whole row opens the article; its menu lies above */
  .what a::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: var(--radius-lg);
  }
  .what a:focus-visible {
    outline: none;
  }
  .what a:focus-visible::after {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .languages {
    margin-inline-start: var(--space-5);
  }
  .bone {
    height: 14px;
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
  }
  .bone.small {
    width: 96px;
    height: 10px;
    margin-top: 5px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  table td {
    padding-block: 6px;
    padding-inline: 0 var(--space-4);
    border-bottom: 1px solid var(--border);
    text-align: start;
    overflow-wrap: anywhere;
  }
  thead th,
  thead button {
    color: var(--text-secondary);
    font-size: 13px;
    font-weight: 500;
  }
  thead button {
    padding: 0;
    border: 0;
    background: none;
  }
  thead [aria-sort] button {
    color: var(--text);
  }
  tbody th {
    font-weight: 500;
  }
  tbody tr:hover {
    background: var(--hover);
  }
  tbody a {
    color: inherit;
    text-decoration: none;
  }
  tbody a:hover {
    text-decoration: underline;
  }
  td:last-child {
    width: 1px;
    padding-inline-end: 0;
  }
  [data-date] {
    white-space: nowrap;
  }
  .first {
    max-width: 46ch;
    margin: 72px auto;
    text-align: center;
  }
  .first p {
    margin: var(--space-3) 0 var(--space-6);
    color: var(--text-secondary);
  }
  @media (max-width: 760px) {
    .list {
      padding: var(--space-6) var(--space-5);
    }
    .tools {
      flex-wrap: wrap;
      margin: var(--space-5) 0 var(--space-3);
    }
    .list .tools .search {
      flex-basis: 100%;
    }
    .tools > :global([role='combobox']) {
      flex: 1;
      min-width: 0;
    }
    .as {
      display: none;
    }
    li {
      display: grid;
      grid-template-columns: auto 1fr auto;
      gap: 2px 14px;
      align-items: start;
      padding-block: var(--space-4);
    }
    .picture {
      grid-row: 1 / 3;
      width: 84px;
      height: 63px;
    }
    li > .state,
    .what {
      grid-column: 2;
    }
    li > :global(.gladoffice-menu-button) {
      grid-area: 1 / 3 / 3;
      margin-inline-end: -10px;
    }
    .what {
      gap: 1px;
    }
  }
</style>
