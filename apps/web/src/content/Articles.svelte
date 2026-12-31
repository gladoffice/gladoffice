<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { Ellipsis, Image, Plus, Rows3, Search, Table2 } from 'lucide'

  type State = 'live' | 'draft' | 'changed' | 'new'

  /** The articles of a collection, as comfortable rows or as a table (docs/spec/site-content.md, 1, B) */
  let {
    label,
    articles = true,
    rows,
    reading = 0,
    table = false,
  }: {
    label: string
    /** what the collection holds is called an article; else the texts name nothing */
    articles?: boolean
    rows: {
      title: string
      picture?: string
      date: string
      sort?: string
      languages?: string[]
      state: State
    }[]
    /** rows whose text is not here yet */
    reading?: number
    table?: boolean
  } = $props()

  const said: Record<State, string> = {
    live: 'Published',
    draft: 'Draft',
    changed: 'Changes not published',
    new: 'Only on this device',
  }
  let shown = $state<'all' | 'live' | 'draft' | 'changed'>('all')
  const kept = $derived(
    shown === 'all'
      ? rows
      : rows.filter(({ state }) => state === shown || (shown === 'changed' && state === 'new')),
  )
</script>

{#snippet state(own: State)}
  <span class="state {own}">{said[own]}</span>
{/snippet}
{#snippet menu(title: string)}
  <button type="button" class="button quiet icon" aria-label="Actions for {title}"
    ><Icon icon={Ellipsis} size={18} /></button
  >
{/snippet}

<div class="list" class:dense={table}>
  <header>
    <h1 tabindex="-1">{label}</h1>
    <a class="button primary" href="#new" data-content-new
      ><Icon icon={Plus} size={18} />{articles ? 'New article' : 'Add'}</a
    >
  </header>

  {#if rows.length || reading}
    <div class="tools">
      <label class="search">
        <Icon icon={Search} size={17} />
        <input type="search" placeholder="Search" aria-label="Search" />
      </label>
      <Select
        label="Show"
        value={shown}
        options={[
          { value: 'all', label: 'All articles' },
          { value: 'live', label: 'Published' },
          { value: 'draft', label: 'Drafts' },
          { value: 'changed', label: 'Changes not published' },
        ]}
        onchange={(event) => (shown = event.currentTarget.value as typeof shown)}
      />
      <Select
        label="Order"
        value="new"
        options={[
          { value: 'new', label: 'Newest first' },
          { value: 'old', label: 'Oldest first' },
          { value: 'title', label: 'By title' },
        ]}
      />
      <div class="as" role="group" aria-label="View">
        <button type="button" class="button quiet icon" aria-label="Rows" aria-pressed={!table}
          ><Icon icon={Rows3} size={18} /></button
        >
        <button type="button" class="button quiet icon" aria-label="Table" aria-pressed={table}
          ><Icon icon={Table2} size={18} /></button
        >
      </div>
    </div>
  {/if}

  {#if table}
    <table data-content-list>
      <thead>
        <tr>
          <th scope="col">Title</th>
          <th scope="col" aria-sort="descending">Date <span aria-hidden="true">↓</span></th>
          <th scope="col">Category</th>
          <th scope="col">Languages</th>
          <th scope="col">State</th>
          <td></td>
        </tr>
      </thead>
      <tbody>
        {#each kept as row (row.title)}
          <tr>
            <th scope="row"><a href="#one"><bdi>{row.title}</bdi></a></th>
            <td>{row.date}</td>
            <td>{row.sort}</td>
            <td>{row.languages?.join(', ')}</td>
            <td>{@render state(row.state)}</td>
            <td>{@render menu(row.title)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else if kept.length || reading}
    <ul data-content-list aria-busy={reading > 0}>
      {#each kept as row (row.title)}
        <li>
          <span class="picture">
            {#if row.picture}<img src={row.picture} alt="" />{:else}<Icon
                icon={Image}
                size={20}
                strokeWidth={1.5}
              />{/if}
          </span>
          <div class="what">
            <a href="#one"><bdi>{row.title}</bdi></a>
            <span class="note"
              ><bdi>{row.date}</bdi>{#if row.languages}<span class="languages"
                  >{row.languages.join(', ')}</span
                >{/if}</span
            >
          </div>
          {@render state(row.state)}
          {@render menu(row.title)}
        </li>
      {/each}
      {#each { length: reading } as _, i (i)}
        <li class="coming" aria-hidden="true">
          <span class="picture"></span>
          <div class="what">
            <span class="bone" style:width="{58 - ((i * 13) % 30)}%"></span>
            <span class="bone small"></span>
          </div>
        </li>
      {/each}
    </ul>
  {:else if rows.length}
    <p class="none">Nothing found. <button type="button" class="button">Show all</button></p>
  {:else}
    <div class="first">
      <h2>{articles ? 'Write your first article' : 'Nothing here yet'}</h2>
      <p>
        {articles
          ? 'A title and a few sentences are enough. You can keep it as a draft until it is ready.'
          : 'Add the first one. You can keep it as a draft until it is ready.'}
      </p>
    </div>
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
    display: grid;
    flex: none;
    width: 104px;
    height: 70px;
    overflow: hidden;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    color: var(--icon-muted);
    place-items: center;
  }
  .picture img {
    width: 100%;
    height: 100%;
    object-fit: cover;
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
  li .button {
    position: relative;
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
    padding: 6px var(--space-4) 6px 0;
    border-bottom: 1px solid var(--border);
    text-align: start;
  }
  thead th {
    color: var(--text-secondary);
    font-size: 13px;
    font-weight: 500;
  }
  thead [aria-sort] {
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
      grid-template-columns: 84px 1fr auto;
      gap: 2px 14px;
      align-items: start;
      padding-block: var(--space-4);
    }
    .picture {
      grid-row: 1 / 3;
      width: 84px;
      height: 63px;
    }
    li > .state {
      grid-column: 2;
    }
    li .button {
      grid-area: 1 / 3 / 3;
      margin-inline-end: -10px;
    }
    .what {
      gap: 1px;
    }
  }
</style>
