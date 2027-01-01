<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { signInText } from '@gladoffice/ui/svelte/sign-in-strings'
  import { untrack } from 'svelte'
  import { locale } from '../i18n'
  import { t } from './strings'
  import { permissionsNote, type CloudflareTarget } from './cloudflare.svelte'
  import TokenField from './TokenField.svelte'

  /** Cloudflare's fields in the Publish dialog, whose styles they take */
  let { target, disabled }: { target: CloudflareTarget; disabled: boolean } = $props()

  const uid = $props.id()
  $effect(() => {
    // with each status that is read, as the accounts are its own
    if (target.status?.as !== undefined) untrack(() => void target.readAccounts())
  })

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
<TokenField
  {target}
  service="cloudflare"
  label={t('API token')}
  note={permissionsNote()}
  page={TOKEN_PAGE}
  {disabled}
/>
{#if target.accounts.length > 1}
  <div class="field">
    <label class="label" for="{uid}-account">{signInText(locale.current, 'account')}</label>
    <Select
      id="{uid}-account"
      bind:value={target.account}
      options={[
        { value: '', label: signInText(locale.current, 'chooseAccount'), disabled: true },
        ...target.accounts.map(({ id, name }) => ({ value: id, label: name })),
      ]}
      {disabled}
      data-publish-account
    />
  </div>
{/if}
