<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Field from '@gladoffice/ui/svelte/TokenField.svelte'
  import type { ComponentProps } from 'svelte'
  import { t } from './strings'
  import type { TokenTarget } from './token.svelte'

  /** A target's token, only while none is kept; it takes the Publish dialog's styles */
  let {
    target,
    ...rest
  }: { target: TokenTarget } & Omit<ComponentProps<typeof Field>, 'token' | 'create'> = $props()
</script>

{#if target.asksToken}
  <Field bind:token={target.token} create={t('Create a token')} {...rest} />
{/if}
