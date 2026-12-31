<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Collection } from '@gladoffice/site-content/config'
  import { dateFormat, readDate } from '@gladoffice/site-content/entry'
  import {
    entriesIn,
    localeOf,
    newEntryPath,
    pathInLocale,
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
  import { inView } from '@gladoffice/ui/in-view'
  import MenuButton from '@gladoffice/ui/svelte/MenuButton.svelte'
  import { untrack } from 'svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import { askConfirm, askText } from '../lib/dialogs.svelte'
  import { notify } from '../lib/notices.svelte'
  import { addressOf, sayFailure, type Site } from './site.svelte'
  import { t } from './strings'

  /** The entries of a collection (docs/spec/site-content.md, 1, B) */
  let { site, collection }: { site: Site; collection: Collection } = $props()

  let query = $state('')
  let by = $state(untrack(() => collection.view.by))
  let descending = $state(untrack(() => collection.view.descending))

  const columns = $derived(columnsOf(collection))
  const entries = $derived(entriesIn(collection, site.content.paths()))
  const files = $derived(entries.map((entry) => listedFile(collection, entry)))
  const rows = $derived(rowsOf(collection, entries, (path) => site.content.textAt(path)))
  const shown = $derived(
    sortRows(searchRows(rows, query, collection), collection, by, descending, currentLang()),
  )
  const read = $derived(files.filter((path) => site.content.textAt(path) !== undefined).length)
  let reading = $state(true)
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
        setTimeout(toLeft)
      })
  })
  let table = $state<HTMLElement>()
  /** from the heading back to the row that was left, unless the person is elsewhere already */
  function toLeft() {
    const { left } = site
    site.left = undefined
    if (!left || !document.activeElement?.matches('h1, body')) return
    const links = [...(table?.querySelectorAll<HTMLElement>('th a') ?? [])]
    links.find((each) => each.getAttribute('href') === address(left))?.focus()
  }

  const address = (entry: string, from?: string) =>
    addressOf({ ...site.place, at: collection.name, entry, ...(from ? { from } : {}) })
  const label = (path: string) => collection.fields.find(({ name }) => name === path)?.label || path
  /** its file in each language, there or not: a draft may be the first of one */
  const places = (path: string) =>
    collection.locales?.place
      ? collection.locales.codes.map(({ code }) => pathInLocale(path, code, collection))
      : [path]
  const isDraft = ({ path }: Row) => places(path).some((each) => site.draftsFor(each).length)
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

  const all = ({ path, locales }: Row) => {
    const own = Object.values(locales)
    return own.length ? own : [path]
  }

  async function remove(row: Row) {
    const message = t('removeAsk', { title: row.title })
    if (!(await askConfirm({ message, confirm: t('removeConfirm') }))) return
    try {
      await site.save(
        all(row).map((path) => ({ path, base: site.content.shaOf(path) })),
        `Delete ${row.path}`,
      )
      for (const draft of places(row.path).flatMap((path) => site.draftsFor(path)))
        site.forget(draft)
      notify(() => t('removed', { title: row.title }), false)
    } catch (error) {
      sayFailure(error)
    }
  }

  async function rename(row: Row) {
    const [folder, file] = [
      row.path.slice(0, row.path.lastIndexOf('/') + 1),
      row.path.split('/').pop()!,
    ]
    const stem = file.replace(/\.[^.]*$/, '')
    const name = await askText({
      title: t('renameTitle'),
      label: t('fileName'),
      value: stem,
      confirm: t('renameConfirm'),
    })
    if (!name?.trim() || name === stem) return
    try {
      const paths = site.content.paths()
      const made = localeOf(newEntryPath(collection, row.values, '', paths, name), collection).path
      const to = folder + made.split('/').pop()!
      const moves = Object.entries(row.locales).map(([code, path]) => [
        path,
        pathInLocale(to, code, collection),
      ])
      if (!moves.length) moves.push([row.path, to])
      const changes = moves.map(async ([from, into]) => {
        const was = (await site.content.read(from!))!
        return [
          { path: from!, base: was.sha },
          { path: into!, content: was.text },
        ]
      })
      await site.save((await Promise.all(changes)).flat(), `Rename ${row.path} to ${to}`)
      const now = places(to)
      for (const [i, from] of places(row.path).entries()) await site.rename(from, now[i]!)
    } catch (error) {
      sayFailure(error)
    }
  }

  const actions = (row: Row) => [
    {
      label: t('open'),
      run: () =>
        (location.hash = address(files[entries.findIndex(({ path }) => path === row.path)]!)),
    },
    ...(collection.may.create
      ? [
          {
            label: t('duplicate'),
            run: () => (location.hash = address('', listedFile(collection, row))),
          },
        ]
      : []),
    ...(collection.may.rename ? [{ label: t('rename'), run: () => void rename(row) }] : []),
    ...(collection.may.delete
      ? [{ label: t('remove'), run: () => void remove(row), attrs: { 'data-content-delete': '' } }]
      : []),
    {
      label: t('onGithub'),
      run: () => void open(site.onGithub(listedFile(collection, row)), '_blank', 'noopener'),
    },
  ]
</script>

{#snippet head(column: string | undefined, text: string)}
  <th scope="col" aria-sort={by === column ? (descending ? 'descending' : 'ascending') : undefined}>
    <button type="button" onclick={() => sort(column)}
      >{text}<span aria-hidden="true">{by === column ? (descending ? ' ↓' : ' ↑') : ''}</span
      ></button
    >
  </th>
{/snippet}

<header>
  <h1 tabindex="-1">{collection.label}</h1>
  <input type="search" bind:value={query} placeholder={t('search')} aria-label={t('search')} />
  {#if collection.may.create}
    <a class="button primary" href={address('')} data-content-new>{t('newEntry')}</a>
  {/if}
</header>
{#if reading && read < files.length}
  <p class="note" role="status">{t('reading', { done: read, total: files.length })}</p>
{/if}
{#if shown.length}
  <table bind:this={table} data-content-list>
    <thead>
      <tr>
        {@render head(undefined, t('entryTitle'))}
        {#each columns as column (column)}{@render head(column, label(column))}{/each}
        {#if collection.locales?.place}<th scope="col">{t('languages')}</th>{/if}
        <td></td>
      </tr>
    </thead>
    <tbody>
      {#each shown.slice(0, drawn) as row (row.path)}
        <tr>
          <th scope="row">
            <a href={address(listedFile(collection, row))}><bdi>{row.title}</bdi></a>
            {#if isDraft(row)}<span class="mark">{t('draftHere')}</span>{/if}
            {#if shownValue(row.values, 'draft', collection) === true}<span class="mark"
                >{t('draft')}</span
              >{/if}
          </th>
          {#each columns as column (column)}<td
              data-date={collection.fields.find(({ name }) => name === column)?.type === 'date' ||
                undefined}>{cell(row, column)}</td
            >{/each}
          {#if collection.locales?.place}<td>{languages(row).join(', ')}</td>{/if}
          <td class="actions">
            <MenuButton
              label="…"
              title={t('actionsFor', { title: row.title })}
              className="button"
              items={actions(row)}
            />
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if drawn < shown.length}
    <div {@attach inView(() => (drawn += 200), { rootMargin: '400px', repeat: true })}></div>
  {/if}
{:else}
  <p>{t(entries.length ? 'nothingFound' : 'noEntries')}</p>
{/if}

<style>
  input {
    flex: 0 1 260px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    padding: var(--space-3);
    border-bottom: 1px solid var(--border);
    text-align: start;
    overflow-wrap: anywhere;
  }
  tbody tr:hover {
    background: var(--hover);
  }
  thead button {
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-secondary);
    font-weight: 500;
  }
  a:not(.button) {
    color: inherit;
  }
  .mark {
    margin-inline-start: var(--space-3);
    padding: 1px 6px;
    border-radius: var(--radius-sm);
    background: var(--bg-selected);
    font-size: var(--text-xs);
    font-weight: 400;
  }
  .actions {
    width: 1px;
  }
  [data-date] {
    white-space: nowrap;
  }
  @media (max-width: 700px) {
    input {
      flex-basis: 100%;
    }
    th[scope='col']:not(:first-child):not([aria-sort]),
    td:not([data-date]):not(.actions) {
      display: none;
    }
    thead {
      display: none;
    }
    th a {
      display: flex;
      align-items: center;
      min-height: 44px;
    }
  }
</style>
