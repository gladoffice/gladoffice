<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { electron } from '@gladoffice/platform/desktop-window'
  import { isRepository, repositoryIn } from '@gladoffice/platform/github-place'
  import { githubFromTheDesktop, type PublishStatus } from '@gladoffice/platform/publish-site'
  import { githubTokenPage, tokenShown } from '@gladoffice/platform/sign-in'
  import RepositoryChoice from '@gladoffice/ui/svelte/RepositoryChoice.svelte'
  import SignIn from '@gladoffice/ui/svelte/SignIn.svelte'
  import { signInText } from '@gladoffice/ui/svelte/sign-in-strings'
  import TokenField from '@gladoffice/ui/svelte/TokenField.svelte'
  import { untrack } from 'svelte'
  import { currentLang } from '../i18n/runtime.svelte'
  import { addressOf, githubStatus, type View } from './site.svelte'
  import { t } from './strings'

  /** Which website, and the token for it (docs/spec/site-content.md, 1, A) */
  let {
    view,
    failure = $bindable(),
    onopen,
  }: {
    view: View
    failure: string | undefined
    onopen: (token?: string, remember?: boolean) => Promise<void>
  } = $props()

  let repository = $state(untrack(() => view.repository))
  let token = $state('')
  let remember = $state(false)
  let working = $state(false)
  let wrong = $state(false)
  let byToken = $state(false)
  let status = $state.raw<PublishStatus>({ token: false, session: false })
  const readStatus = async () => void (status = await githubStatus().catch(() => status))
  // a failure may have ended the sign-in
  $effect(() => {
    void failure
    void readStatus()
  })
  const signedIn = $derived(status.as !== undefined)
  /** none is asked for while one is kept and did not fail */
  const asksToken = $derived(!status.token || (!!failure && !signedIn))
  const given = $derived(asksToken && tokenShown(status, byToken) ? token.trim() : '')
  /** somebody signed in or out: what failed before was another's */
  async function changed() {
    failure = undefined
    await readStatus()
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault()
    const name = repositoryIn(repository)
    wrong = !isRepository(name)
    if (wrong || working) return
    working = true
    const same = name === view.repository
    // the address opens it with the token that is kept; one just written goes with the call
    if (!same) history.pushState(null, '', addressOf({ repository: name }))
    if (!same) dispatchEvent(new HashChangeEvent('hashchange'))
    await onopen(given || undefined, remember)
    working = false
  }
</script>

<form class="open" novalidate onsubmit={submit} data-content-open>
  <header><h1>{t('openTitle')}</h1></header>
  {#if signedIn}
    <RepositoryChoice
      bind:repository
      name="my-site"
      lang={currentLang()}
      disabled={working}
      onend={readStatus}
    />
  {:else}
    <label class="field">
      <span class="label">{t('repository')}</span>
      <input
        bind:value={repository}
        placeholder="owner/name"
        autocapitalize="none"
        spellcheck="false"
        disabled={working}
        data-content-repository
      />
    </label>
  {/if}
  <SignIn
    service="github"
    {status}
    lang={currentLang()}
    asks={asksToken}
    bind:byToken
    disabled={working}
    onchange={changed}
    onsignout={() => githubFromTheDesktop.forget().finally(changed)}
  >
    <TokenField
      bind:token
      label={t('token')}
      steps={[
        signInText(currentLang(), 'tokenRepository'),
        signInText(currentLang(), 'tokenPaste'),
      ]}
      page={githubTokenPage(repositoryIn(repository))}
      create={signInText(currentLang(), 'tokenPage')}
      disabled={working}
    >
      {#if !electron()}
        <label class="check">
          <input type="checkbox" bind:checked={remember} disabled={working} />
          {t('remember')}
        </label>
      {/if}
    </TokenField>
  </SignIn>
  <p class="note">{t('eachSave')}</p>
  {#if wrong || failure}
    <p class="failure" role="alert" data-content-failure>{wrong ? t('failedName') : failure}</p>
  {/if}
  <button class="button primary" disabled={working || !repository.trim() || (asksToken && !given)}
    >{working ? t('opening') : t('open')}</button
  >
</form>

<style>
  .open {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    box-sizing: border-box;
    width: 100%;
    max-width: 440px;
    margin: 0 auto;
    padding: var(--space-6) var(--space-5);
    overflow: auto;
  }
  .open :global(a) {
    color: var(--accent);
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
</style>
