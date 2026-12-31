<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { t } from './strings'
  import type { TokenTarget } from './token.svelte'

  /** A target's token, only while none is kept; it takes the Publish dialog's styles */
  let {
    target,
    label,
    note,
    page,
    disabled,
    children,
  }: {
    target: TokenTarget
    label: string
    /** the permissions it needs */
    note: string
    /** where the person makes one */
    page: string
    disabled: boolean
    children?: Snippet
  } = $props()

  const uid = $props.id()
</script>

{#if target.asksToken}
  <div class="field">
    <label class="label" for="{uid}-token">{label}</label>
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
      {note}
      <a href={page} target="_blank" rel="noopener noreferrer">{t('Create a token')}</a>
    </span>
    {@render children?.()}
  </div>
{/if}
