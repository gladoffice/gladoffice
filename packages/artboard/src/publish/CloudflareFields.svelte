<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from './strings'
  import { permissionsNote, type CloudflareTarget } from './cloudflare.svelte'
  import TokenField from './TokenField.svelte'

  /** Cloudflare's fields in the Publish dialog, whose styles they take */
  let { target, disabled }: { target: CloudflareTarget; disabled: boolean } = $props()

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
<TokenField {target} label={t('API token')} note={permissionsNote()} page={TOKEN_PAGE} {disabled} />
{#if target.status?.session}
  <p class="note" data-publish-session>
    {t('The system keychain is not available: the token is kept until you close GladOffice.')}
  </p>
{/if}
