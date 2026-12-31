<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../i18n'
  import { permissionsNote, type CloudflareTarget } from './cloudflare.svelte'

  /** Cloudflare's fields in the Publish dialog, whose styles they take */
  let { target, disabled }: { target: CloudflareTarget; disabled: boolean } = $props()

  const uid = $props.id()
  const TOKEN_PAGE = `https://dash.cloudflare.com/profile/api-tokens?${new URLSearchParams({
    permissionGroupKeys: JSON.stringify([
      { key: 'workers_scripts', type: 'edit' },
      { key: 'account_settings', type: 'read' },
    ]),
    accountId: '*',
    zoneId: 'all',
    name: 'GladOffice',
  })}`
</script>

<label class="field">
  <span class="label">{t('Site name')}</span>
  <input
    bind:value={target.name}
    {disabled}
    maxlength="63"
    autocapitalize="none"
    spellcheck="false"
    data-publish-name
  />
</label>
{#if target.asksToken}
  <div class="field">
    <label class="label" for="{uid}-token">{t('API token')}</label>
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
      {permissionsNote()}
      <a href={TOKEN_PAGE} target="_blank" rel="noopener noreferrer">{t('Create a token')}</a>
    </span>
  </div>
{/if}
{#if target.status?.session}
  <p class="note" data-publish-session>
    {t('The system keychain is not available: the token is kept until you close GladOffice.')}
  </p>
{/if}
