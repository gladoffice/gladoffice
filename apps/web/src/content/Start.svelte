<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { electron } from '@gladoffice/platform/desktop-window'
  import { isRepository, repositoryIn } from '@gladoffice/platform/github-place'
  import { knownSites } from '@gladoffice/platform/known-sites'
  import { githubFromTheDesktop, type PublishStatus } from '@gladoffice/platform/publish-site'
  import { githubTokenPage } from '@gladoffice/platform/sign-in'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import RepositoryChoice from '@gladoffice/ui/svelte/RepositoryChoice.svelte'
  import SignIn from '@gladoffice/ui/svelte/SignIn.svelte'
  import { Check, ChevronRight, ExternalLink, Globe, Plus } from 'lucide'
  import { tick, untrack } from 'svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import { handed } from '../lib/handed-article.svelte'
  import {
    addressOf,
    failureText,
    githubStatus,
    isTokenFailure,
    repositories,
    type Failure,
    type View,
  } from './site.svelte'
  import Choice from './Choice.svelte'
  import NewSite from './NewSite.svelte'
  import { t } from './strings'

  /** The websites of this device, and the steps to another one (docs/spec/site-content.md, 1, A) */
  let {
    view,
    failure,
    onconnect,
  }: {
    view: View
    /** why the website of the address did not open */
    failure: Failure | undefined
    /** GitHub took a new token */
    onconnect: () => void
  } = $props()

  const known = knownSites()
  let adding = $state(untrack(() => !known.length || !!view.repository || !!failure))
  let way = $state<'have' | 'new'>('have')
  let wrong = $state.raw(untrack(() => failure))
  let token = $state('')
  let remember = $state(false)
  let working = $state(false)
  let element = $state<HTMLElement>()
  /** what the token opens; none until GitHub took one */
  let found = $state.raw<string[]>()
  let typed = $state(untrack(() => view.repository))
  /** what is kept for GitHub; none until it was read */
  let status = $state.raw<PublishStatus>()
  let byToken = $state(false)
  const signedIn = $derived(status?.as !== undefined)
  /** a sign-in is one step, a token two */
  const last = $derived(status?.signIn ? 2 : 3)
  const step = $derived(signedIn || found ? last : token && last === 3 ? 2 : 1)

  const day = (at: number) =>
    new Intl.DateTimeFormat(currentLang(), { dateStyle: 'medium' }).format(at)

  /** asks what a token opens: a new one, else the one that is kept */
  async function connect(given?: string) {
    if (working) return
    working = true
    if (given) wrong = undefined
    try {
      found = await repositories(given, remember)
      if (given && view.repository) onconnect()
    } catch (error) {
      const text = failureText(error)
      if (text) wrong = { text, token: isTokenFailure(error) }
      // a list alone is no reason to ask for another token
      if (!given && !isTokenFailure(error)) found = []
    } finally {
      working = false
    }
    await tick()
    // the field was off while GitHub was asked, and is gone once it took the token
    if (given && document.activeElement === document.body)
      element
        ?.querySelector<HTMLElement>(
          found ? '[data-content-repositories] a, summary' : '[data-publish-token]',
        )
        ?.focus()
  }
  const readStatus = async () =>
    void (status = await githubStatus().catch(() => ({ token: false, session: false })))
  $effect(() => {
    if (!adding || untrack(() => status)) return
    void readStatus().then(() => {
      if (status!.token && !signedIn && !failure?.token) void connect()
    })
  })
  /** somebody signed in or out: what failed or was found before was another's */
  async function changed() {
    wrong = found = undefined
    await readStatus()
    if (signedIn && view.repository) onconnect()
  }

  /** the one that did not open is tried again: its address is there already, so no event tells */
  const again = (repository: string) => void (repository === view.repository && onconnect())
  function openTyped(event: SubmitEvent) {
    event.preventDefault()
    const repository = repositoryIn(typed)
    if (!isRepository(repository)) return void (wrong = { text: t('failedName') })
    location.hash = addressOf({ repository })
    again(repository)
  }

  /** a sentence with names of GitHub's page in it, which stay as they are there */
  const parts = (key: 'tokenChoose' | 'tokenMake') =>
    t(key, {
      access: '\0Repository access\0',
      only: '\0Only select repositories\0',
      make: '\0Generate token\0',
    }).split('\0')
</script>

{#snippet site(name: string, below: string, opened?: string)}
  <span class="tile"><Icon icon={Globe} size={20} strokeWidth={1.75} /></span>
  <span class="name"><strong>{name}</strong><span class="note">{below}</span></span>
  {#if opened}<span class="note opened">{opened}</span>{/if}
  <Icon icon={ChevronRight} size={18} />
{/snippet}

{#snippet head(n: 1 | 2 | 3, title: string)}
  <span class="number" class:done={step > n} aria-hidden="true">
    {#if step > n}<Icon icon={Check} size={16} strokeWidth={2.5} />{:else}{n}{/if}
  </span>
  <h2>{title}</h2>
{/snippet}

{#snippet sentence(key: 'tokenChoose' | 'tokenMake')}
  <li>
    {#each parts(key) as part, i (i)}{#if i % 2}<b lang="en">{part}</b>{:else}{part}{/if}{/each}
  </li>
{/snippet}

{#snippet problem()}
  {#if wrong}<p class="failure" role="alert" data-content-failure>{wrong.text}</p>{/if}
{/snippet}

<!-- how the person gets a token; where they can sign in instead, this and the field are the other way -->
{#snippet tokenPage()}
  <p>{t('tokenAbout')}</p>
  <a
    class="button primary"
    href="{githubTokenPage(view.repository)}&expires_in=366"
    target="_blank"
    rel="noopener noreferrer">{t('openGithub')}<Icon icon={ExternalLink} size={16} /></a
  >
  <p>{t('onThatPage')}</p>
  <ul class="there">
    {@render sentence('tokenChoose')}
    {@render sentence('tokenMake')}
    <li>{t('tokenCopy')}</li>
  </ul>
{/snippet}
{#snippet tokenField()}
  <form
    class="token"
    novalidate
    onsubmit={(event) => {
      event.preventDefault()
      if (token.trim()) void connect(token.trim())
    }}
  >
    <input
      type="password"
      autocomplete="off"
      aria-label={t('token')}
      dir="ltr"
      placeholder="github_pat_…"
      bind:value={token}
      onpaste={(event) => {
        const text = event.clipboardData?.getData('text').trim()
        if (!text || token) return
        event.preventDefault()
        token = text
        void connect(text)
      }}
      disabled={working}
      data-publish-token
    />
    {#if !electron()}
      <label class="keep">
        <input type="checkbox" bind:checked={remember} disabled={working} />
        <span>{t('rememberIt')} <span class="note">{t('rememberNote')}</span></span>
      </label>
    {/if}
    {@render problem()}
    <button
      class="button"
      class:primary={token}
      disabled={working || !token.trim()}
      data-content-connect>{t(working ? 'opening' : 'continue')}</button
    >
  </form>
{/snippet}
{#snippet taken()}
  <p class="note">
    {t('tokenTaken')}
    <button
      type="button"
      class="link"
      onclick={() => {
        found = undefined
        byToken = true
      }}>{t('anotherToken')}</button
    >
  </p>
{/snippet}

<div class="start" bind:this={element} data-content-open>
  <header>
    <h1 tabindex="-1">{t(known.length ? 'yourSites' : 'editSite')}</h1>
    {#if handed.file}
      <p role="status" data-content-handed>{t('willBeArticle', { name: handed.file.name })}</p>
    {/if}
    {#if !known.length}<p>{t('editSiteAbout')}</p>{/if}
  </header>

  {#if known.length}
    <ul class="sites" data-content-known>
      {#each known as each (`${each.repository}\n${each.branch}`)}
        <li>
          <a href={addressOf({ repository: each.repository, branch: each.branch })}
            >{@render site(
              each.name ?? each.repository.split('/')[1]!,
              each.address?.replace(/^https?:\/\/|\/$/g, '') ?? each.repository,
              day(each.at),
            )}</a
          >
        </li>
      {/each}
    </ul>
    {#if !adding}
      <button type="button" class="button add" onclick={() => (adding = true)} data-content-add
        ><Icon icon={Plus} size={18} />{t('addSite')}</button
      >
    {/if}
  {/if}

  {#if adding && !view.repository}
    <Choice
      label={t('howToAdd')}
      options={[
        { value: 'have', title: t('haveSite'), about: t('haveSiteAbout') },
        { value: 'new', title: t('newSite'), about: t('newSiteAbout') },
      ]}
      bind:value={way}
    />
  {/if}
  {#if adding && way === 'new'}
    <NewSite />
  {:else if adding && status}
    <ol>
      {#if status.signIn}
        <li aria-current={step === 1 ? 'step' : undefined}>
          {@render head(1, t('stepSignIn'))}
          <div class="body">
            {#if found}
              {@render taken()}
            {:else if !signedIn && !byToken}
              <p>{t('signInAbout')}</p>
              {@render problem()}
            {/if}
            <SignIn
              service="github"
              {status}
              lang={currentLang()}
              asks={!found}
              bind:byToken
              disabled={working}
              onchange={changed}
              onsignout={() => githubFromTheDesktop.forget().finally(changed)}
            >
              {@render tokenPage()}
              {@render tokenField()}
            </SignIn>
          </div>
        </li>
      {:else}
        <li aria-current={step === 1 ? 'step' : undefined}>
          {@render head(1, t('stepToken'))}
          {#if !found}<div class="body">{@render tokenPage()}</div>{/if}
        </li>
        <li aria-current={step === 2 ? 'step' : undefined}>
          {@render head(2, t('stepPaste'))}
          <div class="body">
            {#if found}{@render taken()}{:else}{@render tokenField()}{/if}
          </div>
        </li>
      {/if}
      <li aria-current={step === last ? 'step' : undefined} class:later={step !== last}>
        {@render head(last, t('stepChoose'))}
        {#if signedIn}
          <form class="body" novalidate onsubmit={openTyped}>
            {@render problem()}
            <RepositoryChoice
              bind:repository={typed}
              name="my-site"
              lang={currentLang()}
              onend={readStatus}
            />
            <button class="button primary" disabled={!typed.trim()} data-content-open-chosen
              >{t('open')}</button
            >
          </form>
        {:else if found}
          <div class="body">
            {@render problem()}
            <ul class="sites" data-content-repositories>
              {#each found as repository (repository)}
                <li>
                  <a href={addressOf({ repository })} onclick={() => again(repository)}
                    >{@render site(repository.split('/')[1]!, repository)}</a
                  >
                </li>
              {/each}
            </ul>
            <details open={!found.length || !!wrong}>
              <summary>{t('notInList')}</summary>
              <form class="typed" novalidate onsubmit={openTyped}>
                <input
                  aria-label={t('nameOnGithub')}
                  placeholder="owner/name"
                  autocapitalize="none"
                  spellcheck="false"
                  bind:value={typed}
                  data-content-repository
                />
                <button class="button" disabled={!typed.trim()}>{t('open')}</button>
              </form>
            </details>
          </div>
        {/if}
      </li>
    </ol>
  {/if}
</div>

<style>
  .start {
    display: flex;
    flex-direction: column;
    gap: 32px;
    box-sizing: border-box;
    max-width: 680px;
    margin: 0 auto;
    padding: 64px var(--space-6);
  }
  header p {
    max-width: 52ch;
    margin: var(--space-4) 0 0;
    color: var(--text-secondary);
    font-size: 16px;
  }
  h1 {
    font-size: 32px;
  }
  ol,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .sites li + li {
    border-top: 1px solid var(--border);
  }
  .sites a {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    margin-inline: calc(-1 * var(--space-4));
    padding: 14px var(--space-4);
    border-radius: var(--radius-lg);
    color: inherit;
    text-decoration: none;
  }
  .sites a:hover {
    background: var(--hover);
  }
  .sites a > :global(svg) {
    flex: none;
    color: var(--text-secondary);
  }
  .sites a > :global(svg:dir(rtl)) {
    scale: -1 1;
  }
  .tile {
    display: grid;
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
    color: var(--accent);
    place-items: center;
  }
  .name {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .name strong {
    font-size: 16px;
    font-weight: 600;
  }
  .add {
    align-self: flex-start;
  }
  ol > li {
    position: relative;
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr);
    align-items: center;
    column-gap: var(--space-5);
    padding-bottom: 32px;
  }
  /* the way from one step to the next */
  ol > li:not(:last-child)::before {
    content: '';
    position: absolute;
    inset-block: 40px 8px;
    inset-inline-start: 15.5px;
    width: 1px;
    background: var(--border-strong);
  }
  .number {
    display: grid;
    box-sizing: border-box;
    width: 32px;
    height: 32px;
    border: 1px solid var(--border-strong);
    border-radius: 50%;
    font-weight: 600;
    place-items: center;
  }
  [aria-current] > .number {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .number.done {
    border-color: transparent;
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
    color: var(--accent);
  }
  .later h2 {
    color: var(--text-secondary);
  }
  .body {
    display: flex;
    grid-column: 2;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-5);
    margin-top: var(--space-3);
    min-width: 0;
  }
  .token {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-5);
  }
  .body p {
    margin: 0;
  }
  .body > :is(.sites, .token, details),
  .token > input {
    width: 100%;
  }
  .there {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin-top: calc(-1 * var(--space-3));
    padding-inline-start: 18px;
    list-style: disc;
  }
  .there b {
    padding: 1px 7px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    font-weight: 500;
    white-space: nowrap;
  }
  .keep {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }
  .keep input {
    width: 16px;
    height: 16px;
    margin: 3px 0 0;
  }
  .keep .note {
    display: block;
  }
  summary {
    color: var(--text-secondary);
  }
  .typed {
    display: flex;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }
  .typed input {
    flex: 1;
    min-width: 0;
  }
  @media (max-width: 760px) {
    .start {
      padding: 32px var(--space-5);
    }
    .opened {
      display: none;
    }
    ol > li {
      column-gap: var(--space-4);
    }
    .there b {
      white-space: normal;
    }
  }
  @media (max-width: 760px), (pointer: coarse) {
    summary {
      padding-block: 11px;
    }
  }
</style>
