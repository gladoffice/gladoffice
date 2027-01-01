<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Params } from '@gladoffice/i18n'
  import { signInText, type SignInText } from '@gladoffice/ui/svelte/sign-in-strings'
  import { locale } from '../i18n'
  import { t } from './strings'
  import type { GithubTarget } from './github.svelte'

  /** What is left to do once, so that each commit reaches the web */
  let { target }: { target: GithubTarget } = $props()
  const text = (key: SignInText, params?: Params) => signInText(locale.current, key, params)
</script>

<div class="next note" data-publish-next>
  {#if target.keptArticles}
    <p data-publish-kept>
      {t('Articles changed in the repository, left as they are: {count}', {
        count: target.keptArticles,
      })}
    </p>
  {/if}
  {#if target.actions}
    <p>
      {t(
        'Only once: add the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to the repository, then run the workflow again. After that every Publish updates the website.',
      )}
      <a
        href="https://github.com/{target.repository}/settings/secrets/actions"
        target="_blank"
        rel="noopener noreferrer">{t('Add the secrets')}</a
      >
    </p>
  {:else}
    <p>
      {t(
        'Only once: in Cloudflare, create an application from this repository. After that every Publish updates the website.',
      )}
      {text('importSteps', { repository: target.repository })}
      <!-- Cloudflare has no address for one repository's import -->
      <a
        href="https://dash.cloudflare.com/?to=/:account/workers-and-pages/create"
        target="_blank"
        rel="noopener noreferrer"
        data-publish-import>{text('openService', { service: 'Cloudflare' })}</a
      >
    </p>
  {/if}
  <dl>
    <!-- with Actions too: a Worker of this name is written over -->
    {#if target.worker}
      <dt>{t('Project name')}</dt>
      <dd>{target.worker}</dd>
    {/if}
    {#if !target.actions}
      {#if target.branch}
        <dt>{t('Branch')}</dt>
        <dd>{target.branch}</dd>
      {/if}
      {#if target.build}
        <dt>{t('Build command')}</dt>
        <dd>{target.build}</dd>
      {/if}
      {#if target.folder}
        <dt>{t('Root directory')}</dt>
        <dd>{target.folder}</dd>
      {/if}
    {/if}
  </dl>
</div>

<style>
  .next {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.25rem 0.75rem;
    margin: 0;
  }

  dd {
    margin: 0;
    overflow-wrap: anywhere;
    user-select: text;
    font-weight: 600;
  }
</style>
