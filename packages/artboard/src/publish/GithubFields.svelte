<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { t } from './strings'
  import { permissionsNote, type GithubTarget } from './github.svelte'
  import TokenField from './TokenField.svelte'

  /** GitHub's fields in the Publish dialog, whose styles they take */
  let { target, disabled }: { target: GithubTarget; disabled: boolean } = $props()

  const tokenPage = $derived(
    `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
      name: 'GladOffice',
      contents: 'write',
      ...(target.actions ? { workflows: 'write' } : {}),
    })}`,
  )
</script>

<label class="field">
  <span class="label">{t('Repository')}</span>
  <input
    bind:value={target.repository}
    {disabled}
    placeholder="owner/name"
    autocapitalize="none"
    spellcheck="false"
    data-publish-repository
  />
</label>
<TokenField
  {target}
  label={t('GitHub token')}
  note={permissionsNote(target.actions)}
  page={tokenPage}
  {disabled}
>
  {#if target.inPage}
    <label class="check">
      <input type="checkbox" bind:checked={target.remember} {disabled} data-publish-remember />
      {t('Remember the token in this browser, unencrypted')}
    </label>
  {/if}
</TokenField>
{#if target.status?.session && !target.inPage}
  <p class="note" data-publish-session>
    {t('The system keychain is not available: the token is kept until you close GladOffice.')}
  </p>
{/if}
<details bind:open={target.open} data-publish-options>
  <summary>{t('Options')}</summary>
  <div class="options">
    <label class="field">
      <span class="label">{t('Branch')}</span>
      <input
        bind:value={target.branch}
        {disabled}
        placeholder={t('Default branch')}
        autocapitalize="none"
        spellcheck="false"
        data-publish-branch
      />
    </label>
    <label class="field">
      <span class="label">{t('Folder in the repository')}</span>
      <input
        bind:value={target.folder}
        {disabled}
        autocapitalize="none"
        spellcheck="false"
        data-publish-folder
      />
    </label>
    <div class="field">
      <span class="label" id="publish-form">{t('Publish as')}</span>
      <Select
        bind:value={target.form}
        options={[
          { value: 'folder', label: t('Website files') },
          { value: 'astro', label: t('Astro project') },
          { value: 'hugo', label: t('Hugo project') },
        ]}
        labelledby="publish-form"
        {disabled}
        data-publish-form
      />
    </div>
    <label class="check">
      <input type="checkbox" bind:checked={target.actions} {disabled} data-publish-actions />
      {t('Publish with GitHub Actions')}
    </label>
    {#if target.project}
      <p class="note" data-publish-project>{t('Project name')}: {target.project}</p>
    {/if}
  </div>
</details>
<p class="note">{t('Everyone can see the files of a public repository.')}</p>
{#if target.inPage}
  <p class="note" data-publish-desktop>
    {t('The desktop app can publish the website straight to Cloudflare.')}
  </p>
{/if}

<style>
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--color-ink-600);
    cursor: pointer;
  }

  summary {
    font-size: 0.8125rem;
    color: var(--color-ink-600);
    cursor: pointer;
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding-top: 0.75rem;
  }
</style>
