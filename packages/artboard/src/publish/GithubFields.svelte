<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n'
  import { permissionsNote, type GithubTarget } from './github.svelte'

  /** GitHub's fields in the Publish dialog, whose styles they take */
  let { target, disabled }: { target: GithubTarget; disabled: boolean } = $props()

  const uid = $props.id()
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
{#if target.asksToken}
  <div class="field">
    <label class="label" for="{uid}-token">{t('GitHub token')}</label>
    <input
      id="{uid}-token"
      type="password"
      autocomplete="off"
      bind:value={target.token}
      {disabled}
      aria-describedby="{uid}-note"
      data-publish-token
    />
    <span id="{uid}-note" class="note">
      {permissionsNote(target.actions)}
      <a href={tokenPage} target="_blank" rel="noopener noreferrer">{t('Create a token')}</a>
    </span>
    {#if target.inPage}
      <label class="check">
        <input type="checkbox" bind:checked={target.remember} {disabled} data-publish-remember />
        {t('Remember the token in this browser, unencrypted')}
      </label>
    {/if}
  </div>
{/if}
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
    <label class="check">
      <input type="checkbox" bind:checked={target.astro} {disabled} data-publish-astro />
      {t('Publish as an Astro project')}
    </label>
    <label class="check">
      <input type="checkbox" bind:checked={target.actions} {disabled} data-publish-actions />
      {t('Publish with GitHub Actions')}
    </label>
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
