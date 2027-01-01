<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  /** The field for a service's token; the form around it styles `.field`, `.label` and `.note` */
  let {
    token = $bindable(),
    label,
    note,
    steps,
    page,
    create,
    disabled = false,
    children,
  }: {
    token: string
    label: string
    /** the permissions it needs */
    note?: string
    /** in place of the note: what to do after that page is open */
    steps?: string[]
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
  {#snippet link()}
    <a href={page} target="_blank" rel="noopener noreferrer" data-token-page>{create}</a>
  {/snippet}
  {#if steps}
    <ol id="{uid}-note" class="note">
      <li>{@render link()}</li>
      {#each steps as step (step)}<li>{step}</li>{/each}
    </ol>
  {:else}
    <span id="{uid}-note" class="note">{note} {@render link()}</span>
  {/if}
  {@render children?.()}
</div>

<style>
  ol {
    margin: 0;
    padding-inline-start: 1.25rem;
  }
</style>
