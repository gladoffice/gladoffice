<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { SignInService } from '@gladoffice/platform/sign-in'
  import SignIn from '@gladoffice/ui/svelte/SignIn.svelte'
  import Field from '@gladoffice/ui/svelte/TokenField.svelte'
  import type { ComponentProps } from 'svelte'
  import { locale } from '../i18n'
  import { t } from './strings'
  import type { TokenTarget } from './token.svelte'

  /**
   * A target's sign-in or token, the token only while none is kept; it takes the Publish dialog's styles
   */
  let {
    target,
    service,
    disabled = false,
    create = t('Create a token'),
    ...rest
  }: {
    target: TokenTarget
    service: SignInService
    create?: string
  } & Omit<ComponentProps<typeof Field>, 'token' | 'create'> = $props()
</script>

<SignIn
  {service}
  status={target.status}
  lang={locale.current}
  asks={target.asksToken}
  bind:byToken={target.byToken}
  {disabled}
  onchange={() => target.accepted()}
  onsignout={() => target.forget()}
>
  <Field bind:token={target.token} {create} {disabled} {...rest} />
</SignIn>
{#if target.status?.session && !target.signedIn && target.sessionNote}
  <p class="note" data-publish-session>
    {t('The system keychain is not available: the token is kept until you close GladOffice.')}
  </p>
{/if}
