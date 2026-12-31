<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    GITHUB_INSTALL_PAGE,
    newRepositoryPage,
    signInChoices,
  } from '@gladoffice/platform/sign-in'
  import { untrack } from 'svelte'
  import Select from './Select.svelte'
  import { signInFailure, signInText, type SignInText } from './sign-in-strings.svelte'

  /**
   * The repositories a person signed in with GitHub lets the app write to
   * (docs/spec/publish-sign-in.md, 2); it takes the styles of the form around it as TokenField does.
   */
  let {
    repository = $bindable(),
    name,
    lang,
    disabled = false,
    onend,
  }: {
    repository: string
    /** what a new repository is called */
    name: string
    lang: string
    disabled?: boolean
    /** the sign-in has ended */
    onend: () => unknown
  } = $props()

  const uid = $props.id()
  const text = (key: SignInText) => signInText(lang, key)

  let names = $state.raw<string[]>()
  let failure = $state<string>()
  let reading = false

  async function read() {
    if (reading || disabled) return
    reading = true
    const before = repository
    const answer = await signInChoices('github').catch((error: unknown) => ({
      failed: 'refused' as const,
      detail: String(error),
    }))
    reading = false
    if ('failed' in answer) {
      failure = signInFailure(lang, 'github', answer)
      if (answer.failed === 'signed-out') onend()
      return
    }
    failure = undefined
    // a publish has begun: what is new waits for the next time
    if (disabled) return
    const found = answer.map(({ name }) => name)
    const added = names && found.filter((each) => !names!.includes(each))
    names = found
    // the person chose one meanwhile
    if (repository !== before) return
    if (added?.length === 1) repository = added[0]!
    else if (!repository.trim() && found.length === 1) repository = found[0]!
  }
  $effect(() => {
    if (!disabled) untrack(() => void read())
  })

  const options = $derived([
    { value: '', label: text(names || failure ? 'chooseRepository' : 'loading'), disabled: true },
    // the document's own, which the list may not have
    ...[...new Set([...(repository ? [repository] : []), ...(names ?? [])])].map((each) => ({
      value: each,
      label: each,
    })),
  ])
</script>

<!-- back from GitHub's page -->
<svelte:window onfocus={() => void read()} />

<div class="field">
  <label class="label" for="{uid}-repository">{text('repository')}</label>
  <Select
    id="{uid}-repository"
    bind:value={repository}
    {options}
    {disabled}
    data-repository-choice
  />
  {#if names?.length === 0}<span class="note">{text('noRepository')}</span>{/if}
  <span class="note links">
    <a href={newRepositoryPage(name)} target="_blank" rel="noopener noreferrer" data-repository-new
      >{text('createRepository')}</a
    >
    <a href={GITHUB_INSTALL_PAGE} target="_blank" rel="noopener noreferrer" data-repository-allow
      >{text('allowRepository')}</a
    >
  </span>
  {#if failure}<span class="failure" role="alert" data-repository-failure>{failure}</span>{/if}
</div>

<style>
  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
  }

  .failure {
    font-size: 0.875rem;
    color: var(--danger);
    overflow-wrap: anywhere;
  }
</style>
