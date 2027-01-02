<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Item } from '@gladoffice/site-content/config'
  import { DataError } from '@gladoffice/site-content/entry'
  import { isArticles } from '@gladoffice/site-content/places'
  import { tick, untrack } from 'svelte'
  import '../i18n/en-late'
  import { t as shellText } from '../i18n/runtime.svelte'
  import { handed } from '../lib/handed-article.svelte'
  import { notify } from '../lib/notices.svelte'
  import Article from './Article.svelte'
  import Articles from './Articles.svelte'
  import Frame, { type Content, type Group } from './Frame.svelte'
  import Pictures from './Pictures.svelte'
  import {
    addressOf,
    blame,
    failureText,
    hasToken,
    isTokenFailure,
    openSite,
    siteAt,
    viewIn,
    type Failure,
    type Site,
    type Unset,
  } from './site.svelte'
  import Start from './Start.svelte'
  import { t } from './strings'

  /** The content of a published website, in Home's place (docs/spec/site-content.md, 1) */
  let { query = '' }: { query?: string } = $props()

  const view = $derived(viewIn(query))
  let site = $state.raw<Site>()
  /** the website has no .pages.yml yet */
  let unset = $state.raw<Unset>()
  let failure = $state.raw<Failure>()
  /** the person has to say which website, or give a token */
  let asks = $state(false)
  let page = $state<HTMLElement>()

  /** `anew`: the person asks for it again, so a site that was turned down is opened once more */
  async function open(anew = false) {
    const { repository, branch } = view
    const known = anew ? undefined : siteAt(view)
    const refused = known?.refused
    failure = refused?.said ? { text: refused.said, token: true } : undefined
    site = failure ? undefined : known
    unset = undefined
    const has = await hasToken().catch(() => false)
    asks = !site && (!repository || !!failure || !has)
    // a new entry that was saved has its own address since, which no event told
    if (failure && location.hash.startsWith('#/content?')) query = location.hash.split('?')[1]!
    // forgotten, not turned down; a sign-in that ended is gone too, and is said
    if (failure && !refused?.signedOut && !has) failure = undefined
    if (site || asks) return
    try {
      const found = await openSite({ repository, branch })
      if (repository !== view.repository || branch !== view.branch) return
      if ('proposal' in found) unset = found
      else site = found
    } catch (error) {
      const text = reasonOf(error)
      failure = text ? { text, token: isTokenFailure(error) } : undefined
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
      if (reason) notify(reason, blame(error))
    }
  }
  // a document that was handed over waits only while the person looks for its place
  $effect(() => () => (handed.file = undefined))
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
  const listed = (items: Item[]): (Content | Group)[] =>
    items.map((item) =>
      item.type === 'group'
        ? { label: item.label, items: listed(item.items) }
        : {
            label: item.label,
            kind: item.type === 'collection' && isArticles(item) ? 'articles' : 'page',
            href: addressOf({
              ...site!.place,
              at: item.name,
              ...(item.type === 'file' ? { entry: item.path } : {}),
            }),
            current: item === shown && !library,
          },
    )
  const contents = $derived(
    site && [
      ...listed(site.config.items),
      ...site.config.media.map((each, i): Content => ({
        label: each.label,
        kind: 'media',
        href: addressOf({ ...site!.place, at: `media:${i}` }),
        current: each === library,
      })),
    ],
  )
  /** files become articles, or the document that Docs handed over does */
  const adds = $derived(!!view.add || (!view.at && !!handed.file))
  const editing = $derived(!library && view.entry !== undefined && shown?.type === 'collection')

  // the heading of a view that opens gets the focus, but not that of the page itself
  let before: string | undefined
  $effect(() => {
    const now = site && `${view.at}\n${view.entry}\n${view.add}`
    if (before !== undefined && now !== before)
      void tick().then(() => page?.querySelector<HTMLElement>('h1')?.focus())
    before = now
  })
</script>

<div class="content-page" bind:this={page}>
  <Frame site={editing ? undefined : site?.website} {contents}>
    {#if site}
      {#if site.config.problems.length && !editing}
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
        {#key library}<Pictures {site} media={library} />{/key}
      {:else if adds}
        {@const collection = view.at && shown?.type === 'collection' ? shown : undefined}
        {#await import('./AddFiles.svelte') then { default: AddFiles }}
          {#key collection}<AddFiles {site} {collection} />{/key}
        {:catch error}
          <p class="failure" role="alert">{t('failed', { error: String(error) })}</p>
        {/await}
      {:else if shown && (view.entry !== undefined || shown.type === 'file')}
        {#key `${shown.name}\n${view.entry}\n${view.from}\n${view.draft}`}
          <Article
            {site}
            content={shown}
            path={view.entry ?? shown.path}
            from={view.from}
            draft={view.draft}
          />
        {/key}
      {:else if shown}
        {#key shown}<Articles {site} collection={shown} />{/key}
      {/if}
    {:else if asks}
      {#key view.repository}<Start {view} {failure} onconnect={() => void open(true)} />{/key}
    {:else}
      <div class="wait">
        {#if unset}
          {#await import('./FoundContent.svelte') then { default: FoundContent }}
            <FoundContent proposal={unset.proposal} onuse={use} />
          {/await}
        {:else}
          <p
            class:failure
            role={failure ? 'alert' : 'status'}
            data-content-failure={failure ? '' : undefined}
          >
            {failure?.text ?? t('opening')}
          </p>
        {/if}
        <a href="#/content">{t('allSites')}</a>
        <a href="#/home">{shellText('backToHome')}</a>
      </div>
    {/if}
  </Frame>
</div>

<style>
  .content-page {
    height: 100%;
  }
  .wait {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-4);
    max-width: 680px;
    margin: 0 auto;
    padding: 64px var(--space-6);
  }
  .wait p {
    margin: 0;
  }
  .wait a {
    color: var(--accent);
  }
  .problems {
    margin: var(--space-5) 48px 0;
    color: var(--warning);
  }
  /* a finger needs 44 px, as in Frame.svelte; the gap makes up the rest */
  @media (max-width: 760px), (pointer: coarse) {
    .wait a {
      padding-block: 4px;
    }
  }
</style>
