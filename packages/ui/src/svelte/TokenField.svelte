<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  /** The field for a service's token; the form around it styles `.field`, `.label` and `.note` */
  let {
    token = $bindable(),
    label,
    note,
    page,
    create,
    disabled = false,
    children,
  }: {
    token: string
    label: string
    /** the permissions it needs */
    note: string
    /** where the person makes one, and that link's text */
    page: string
    create: string
    disabled?: boolean
    children?: Snippet
  } = $props()

  const uid = $props.id()
</script>

<div class="field">
  <label class="label" for="{uid}-token">{label}</label>
  <input
    id="{uid}-token"
    type="password"
    autocomplete="off"
    bind:value={token}
    {disabled}
    aria-describedby="{uid}-note"
    data-publish-token
  />
  <span id="{uid}-note" class="note">
    {note}
    <a href={page} target="_blank" rel="noopener noreferrer">{create}</a>
  </span>
  {@render children?.()}
</div>
