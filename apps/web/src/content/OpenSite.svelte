<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { electron } from '@gladoffice/platform/desktop-window'
  import { isRepository, repositoryIn } from '@gladoffice/platform/github-place'
  import TokenField from '@gladoffice/ui/svelte/TokenField.svelte'
  import { untrack } from 'svelte'
  import { addressOf, hasToken, type View } from './site.svelte'
  import { t } from './strings'

  /** Which website, and the token for it (docs/spec/site-content.md, 1, A) */
  let {
    view,
    failure,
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
  /** none is asked for while one is kept and did not fail */
  let kept = $state(false)
  void hasToken().then(
    (has) => (kept = has),
    () => {},
  )
  const asksToken = $derived(!kept || !!failure)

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
    await onopen(token.trim() || undefined, remember)
    working = false
  }
</script>

<form class="open" novalidate onsubmit={submit} data-content-open>
  <h1>{t('openTitle')}</h1>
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
  {#if asksToken}
    <TokenField
      bind:token
      label={t('token')}
      note={t('tokenNote')}
      page="https://github.com/settings/personal-access-tokens/new?name=GladOffice&contents=write"
      create={t('createToken')}
      disabled={working}
    >
      {#if !electron()}
        <label class="check">
          <input type="checkbox" bind:checked={remember} disabled={working} />
          {t('remember')}
        </label>
      {/if}
    </TokenField>
  {/if}
  <p class="note">{t('eachSave')}</p>
  {#if wrong || failure}
    <p class="failure" role="alert" data-content-failure>{wrong ? t('failedName') : failure}</p>
  {/if}
  <button
    class="button primary"
    disabled={working || !repository.trim() || (asksToken && !token.trim())}
    >{working ? t('opening') : t('open')}</button
  >
</form>

<style>
  .open {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-5);
    box-sizing: border-box;
    width: 100%;
    max-width: 440px;
    margin: 0 auto;
    padding: var(--space-6) var(--space-5);
    overflow: auto;
  }
  h1 {
    margin: 0;
    font-size: 22px;
  }
  .open :global(.field) {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .open :global(.label) {
    font-weight: 500;
  }
  .open :global(a) {
    color: var(--accent);
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  p {
    margin: 0;
  }
</style>
