<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from './strings'
  import type { GithubTarget } from './github.svelte'

  /** What is left to do once, so that each commit reaches the web */
  let { target }: { target: GithubTarget } = $props()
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
      <a
        href="https://developers.cloudflare.com/workers/ci-cd/builds/#connect-a-new-worker"
        target="_blank"
        rel="noopener noreferrer">{t('How to connect the repository')}</a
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
