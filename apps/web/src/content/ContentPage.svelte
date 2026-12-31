<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '@gladoffice/ui/form-controls.css'
  import { DataError } from '@gladoffice/site-content/entry'
  import type { Item } from '@gladoffice/site-content/config'
  import { tick, untrack } from 'svelte'
  import '../i18n/en-late'
  import { t as shellText } from '../i18n/runtime.svelte'
  import { notify } from '../lib/notices.svelte'
  import Entry from './Entry.svelte'
  import EntryList from './EntryList.svelte'
  import Library from './Media.svelte'
  import OpenSite from './OpenSite.svelte'
  import {
    addressOf,
    failureText,
    hasToken,
    openSite,
    siteAt,
    viewIn,
    type Site,
    type Unset,
  } from './site.svelte'
  import { t } from './strings'

  /** The content of a published website, in Home's place (docs/spec/site-content.md, 1) */
  let { query = '' }: { query?: string } = $props()

  const view = $derived(viewIn(query))
  let site = $state.raw<Site>()
  /** the website has no .pages.yml yet */
  let unset = $state.raw<Unset>()
  let failure = $state<string>()
  /** the person has to say which website, or give a token */
  let asks = $state(false)
  let page = $state<HTMLElement>()

  async function open(token?: string, remember?: boolean) {
    const { repository, branch } = view
    const known = token ? undefined : siteAt(view)
    failure = known?.refused
    site = failure ? undefined : known
    unset = undefined
    asks = !site && (!repository || !!failure || (!token && !(await hasToken().catch(() => false))))
    // a new entry that was saved has its own address since, which no event told
    if (failure && location.hash.startsWith('#/content?')) query = location.hash.split('?')[1]!
    // forgotten, not turned down
    if (failure && !(await hasToken().catch(() => true))) failure = undefined
    if (site || asks) return
    try {
      const found = await openSite({ repository, branch }, token, remember)
      if (repository !== view.repository || branch !== view.branch) return
      if ('proposal' in found) unset = found
      else site = found
    } catch (error) {
      failure = reasonOf(error)
      asks = !(error instanceof DataError)
    }
  }
  const reasonOf = (error: unknown) =>
    error instanceof DataError ? t('badConfig', { reason: error.message }) : failureText(error)

  async function use(chosen: Parameters<Unset['use']>[0]) {
    const from = unset
    try {
      const made = await from?.use(chosen)
      if (!made || unset !== from) return
      ;[site, unset] = [made, undefined]
      await tick()
      page?.querySelector<HTMLElement>('h1')?.focus()
    } catch (error) {
      const reason = reasonOf(error)
      if (reason) notify(reason, true)
    }
  }
  $effect(() => {
    void [view.repository, view.branch, site?.refused]
    untrack(() => void open())
  })

  const shown = $derived(
    site?.contents.find(({ name }) => name === (view.at ?? site?.contents[0]?.name)),
  )

  const library = $derived(
    view.at?.startsWith('media:') ? site?.config.media[Number(view.at.slice(6))] : undefined,
  )

  // the heading of a view that opens gets the focus, but not that of the page itself
  let before: string | undefined
  $effect(() => {
    const now = site && `${view.at}\n${view.entry}`
    if (before !== undefined && now !== before)
      void tick().then(() => page?.querySelector<HTMLElement>('h1')?.focus())
    before = now
  })
</script>

{#snippet items(list: Item[])}
  <ul>
    {#each list as item (item.name)}
      <li>
        {#if item.type === 'group'}
          <span class="group">{item.label}</span>
          {@render items(item.items)}
        {:else}
          <a
            href={addressOf({
              ...site!.place,
              at: item.name,
              ...(item.type === 'file' ? { entry: item.path } : {}),
            })}
            aria-current={item === shown ? 'page' : undefined}>{item.label}</a
          >
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<section class="content-page gladoffice-form" aria-label={t('title')} data-content bind:this={page}>
  {#if site}
    {#if view.entry === undefined}
      <nav aria-label={t('contents')}>
        <p class="place">{site.place.repository}</p>
        {@render items(site.config.items)}
        {#if site.config.media.length}
          <p class="group">{t('media')}</p>
          <ul>
            {#each site.config.media as each, i (i)}
              <li>
                <a
                  href={addressOf({ ...site.place, at: `media:${i}` })}
                  aria-current={each === library ? 'page' : undefined}>{each.label}</a
                >
              </li>
            {/each}
          </ul>
        {/if}
        <a class="other" href="#/content">{t('otherSite')}</a>
        <a href="#/home">{shellText('backToHome')}</a>
      </nav>
    {/if}
    <div class="view">
      {#if site.config.problems.length && view.entry === undefined}
        <details class="problems">
          <summary>{t('configProblems')}</summary>
          <ul>
            {#each site.config.problems as { at, reason } (at + reason)}
              <li><code>{at}</code> ({reason})</li>
            {/each}
          </ul>
        </details>
      {/if}
      {#if library}
        {#key library}<Library {site} media={library} />{/key}
      {:else if shown && (view.entry !== undefined || shown.type === 'file')}
        {#key `${shown.name}\n${view.entry}\n${view.from}`}
          <Entry {site} content={shown} path={view.entry ?? shown.path} from={view.from} />
        {/key}
      {:else if shown}
        {#key shown}<EntryList {site} collection={shown} />{/key}
      {/if}
    </div>
  {:else if asks}
    <OpenSite {view} {failure} onopen={open} />
  {:else if unset}
    <nav aria-label={t('contents')}>
      <p class="place">{view.repository}</p>
      <a class="other" href="#/content">{t('otherSite')}</a>
      <a href="#/home">{shellText('backToHome')}</a>
    </nav>
    <div class="view">
      {#await import('./FoundContent.svelte') then { default: FoundContent }}
        <FoundContent proposal={unset.proposal} onuse={use} />
      {/await}
    </div>
  {:else}
    <div class="view">
      <a href="#/home">{shellText('backToHome')}</a>
      <p role={failure ? 'alert' : 'status'} data-content-failure={failure ? '' : undefined}>
        {failure ?? t('opening')}
      </p>
    </div>
  {/if}
</section>

<style>
  .content-page {
    --accent: var(--kind-web-accent);
    --accent-dark: var(--kind-web-accent-hover);
    --on-accent: var(--kind-web-on-accent);
    display: flex;
    height: 100%;
    background: var(--surface);
    color: var(--text);
    font-size: var(--text-md);
  }
  nav {
    flex: none;
    width: 220px;
    overflow: auto;
    padding: var(--space-5);
    border-inline-end: 1px solid var(--border);
    box-sizing: border-box;
  }
  .place {
    margin: 0 0 var(--space-4);
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  nav ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  nav li ul {
    padding-inline-start: var(--space-4);
  }
  nav a,
  .group {
    display: block;
    padding: 6px var(--space-3);
    border-radius: var(--radius-md);
    color: inherit;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  p.group {
    margin: var(--space-4) 0 0;
  }
  .group,
  .other {
    color: var(--text-secondary);
  }
  .other {
    margin-top: var(--space-5);
  }
  nav a:hover {
    background: var(--hover);
  }
  nav a[aria-current] {
    background: var(--bg-selected);
    font-weight: 600;
  }
  .view {
    flex: 1;
    min-width: 0;
    overflow: auto;
    padding: var(--space-5);
  }
  .problems {
    margin-bottom: var(--space-4);
    color: var(--warning);
  }
  .content-page :global {
    :is(h1, h2):focus {
      outline: none;
    }
    :is(header, .tabs, .draft) {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-4);
      margin-bottom: var(--space-5);
    }
    h1 {
      flex: 1 1 200px;
      min-width: 0;
      margin: 0;
      font-size: 20px;
      overflow-wrap: anywhere;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
      min-width: 0;
    }
    :is(.label, .field > label, legend) {
      font-weight: 500;
    }
    .code {
      font-family: var(--font-mono);
      line-height: 1.5;
    }
    .button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      min-height: 32px;
      padding: 0 var(--space-4);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      background: var(--surface);
      color: var(--text);
      font-weight: 500;
      text-decoration: none;
      white-space: nowrap;
    }
    .button:hover:not(:disabled) {
      background: var(--hover);
    }
    .button:is([aria-pressed='true'], [aria-current]) {
      background: var(--bg-selected);
    }
    .button.primary {
      border-color: var(--accent);
      background: var(--accent);
      color: var(--on-accent);
    }
    .button.primary:hover:not(:disabled) {
      background: var(--accent-dark);
    }
    /* a text of the website has a direction of its own */
    :is(pre, input, textarea, .ProseMirror :is(p, h1, h2, h3, h4)) {
      unicode-bidi: plaintext;
    }
    .failure {
      margin: 0;
      color: var(--danger);
      overflow-wrap: anywhere;
    }
    .note {
      margin: 0;
      color: var(--text-secondary);
      font-size: var(--text-sm);
    }
  }
  @media (max-width: 700px) {
    .content-page {
      flex-direction: column;
      overflow: auto;
    }
    nav {
      width: auto;
      border-inline-end: 0;
      border-bottom: 1px solid var(--border);
    }
    nav,
    .view {
      flex: none;
      overflow: visible;
    }
    .content-page
      :global(:is(.button, input:not([type='checkbox']), nav a, select, [role='combobox'])) {
      min-height: 44px;
    }
    nav a {
      display: flex;
      align-items: center;
    }
  }
</style>
