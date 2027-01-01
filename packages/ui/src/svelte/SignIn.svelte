<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { copyText } from '@gladoffice/platform/error-report'
  import type { PublishFailure, PublishStatus } from '@gladoffice/platform/publish-site'
  import {
    cancelSignIn,
    signInEnd,
    startSignIn,
    tokenShown,
    type SignInService,
    type SignInStep,
  } from '@gladoffice/platform/sign-in'
  import { onDestroy, type Snippet } from 'svelte'
  import { SERVICES, signInFailure, signInText, type SignInText } from './sign-in-strings.svelte'

  /**
   * Signing in with GitHub or Cloudflare in place of a token (docs/spec/publish-sign-in.md, 2), in the
   * desktop app; where there is no sign-in it is the token field alone.
   */
  let {
    service,
    status,
    lang,
    asks,
    byToken = $bindable(false),
    disabled = false,
    onchange,
    onsignout,
    children,
  }: {
    service: SignInService
    /** none: not read yet */
    status: PublishStatus | undefined
    lang: string
    /** a token is needed: none is kept, or the kept one did not do */
    asks: boolean
    /** the person wants to paste a token */
    byToken?: boolean
    disabled?: boolean
    /** somebody signed in: the status is to be read again */
    onchange: () => unknown
    onsignout: () => Promise<unknown>
    /** the token field */
    children: Snippet
  } = $props()

  const name = $derived(SERVICES[service])
  const text = (key: SignInText) => signInText(lang, key, { service: name })

  let step = $state.raw<SignInStep>()
  let busy = $state(false)
  let copied = $state(false)
  let failure = $state<string>()
  let gone = false
  const who = $derived(
    status?.as === undefined
      ? undefined
      : status.as
        ? signInText(lang, 'signedInAs', { name: status.as })
        : text('signedIn'),
  )

  const say = (failed: PublishFailure) => (failure = signInFailure(lang, service, failed))
  const wrong = (error: unknown) => say({ failed: 'refused', detail: String(error) })

  async function signIn() {
    failure = undefined
    copied = false
    byToken = false
    busy = true
    try {
      const begun = await startSignIn(service, text('goBack'))
      if (gone) return void cancelSignIn()
      if ('failed' in begun) return void say(begun)
      step = begun
      const end = await signInEnd()
      if (gone) return
      if ('failed' in end) say(end)
      else await onchange()
    } catch (error) {
      wrong(error)
    } finally {
      step = undefined
      busy = false
    }
  }

  async function signOut() {
    failure = undefined
    busy = true
    await onsignout().catch(wrong)
    busy = false
  }

  onDestroy(() => {
    gone = true
    if (busy) void cancelSignIn()
  })
</script>

<!-- there before its words, or they are not read; what is seen of them is hidden from a screen
     reader, which would find them twice -->
<p class="said" role="status">
  {who ??
    (step ? `${step.code ? `${text('enterCode')} ${step.code} ` : ''}${text('waiting')}` : '')}
</p>
{#if status?.as !== undefined}
  <div class="row" data-sign-in="done">
    <span aria-hidden="true" data-sign-in-name>{who}</span>
    <button type="button" disabled={disabled || busy} onclick={signOut} data-sign-out
      >{text('signOut')}</button
    >
  </div>
  {#if status.session}<p class="note" data-sign-in-session>{text('session')}</p>{/if}
{:else if status && asks}
  {#if step}
    <div class="wait" data-sign-in="waiting">
      {#if step.code}
        <p aria-hidden="true">{text('enterCode')}</p>
        <div class="row">
          <span class="code" aria-hidden="true" data-sign-in-code>{step.code}</span>
          <button
            type="button"
            onclick={async () => (copied = await copyText(step!.code!))}
            data-sign-in-copy>{text(copied ? 'copied' : 'copy')}</button
          >
        </div>
      {/if}
      <p class="note" aria-hidden="true">{text('waiting')}</p>
      <div class="row">
        <a
          class:primary={step.code}
          href={step.address}
          target="_blank"
          rel="noopener noreferrer"
          data-sign-in-open>{text('openService')}</a
        >
        <button type="button" onclick={() => void cancelSignIn()} data-sign-in-cancel
          >{text('cancel')}</button
        >
      </div>
    </div>
  {:else}
    {#if tokenShown(status, byToken)}{@render children()}{/if}
    {#if status.signIn}
      <div class="row">
        <button
          type="button"
          class:primary={!byToken}
          disabled={disabled || busy}
          onclick={signIn}
          data-sign-in="offered">{text('signInWith')}</button
        >
        {#if !byToken}
          <button
            type="button"
            class="link"
            disabled={disabled || busy}
            onclick={() => (byToken = true)}
            data-sign-in-token>{text('useToken')}</button
          >
        {/if}
      </div>
    {/if}
  {/if}
{/if}
{#if failure}<p class="failure" role="alert" data-sign-in-failure>{failure}</p>{/if}

<style>
  .wait {
    display: flex;
    flex-direction: column;
    gap: 0.625rem;
  }

  p {
    margin: 0;
    font-size: 0.875rem;
  }

  .said {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }

  .note {
    font-size: 0.8125rem;
    color: var(--color-text-secondary);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 0.75rem;
    font-size: 0.875rem;
  }

  .code {
    font-family: var(--font-mono);
    font-size: 1.75rem;
    font-weight: 600;
    letter-spacing: 0.08em;
    user-select: text;
    /* letters and digits typed in this order in every language */
    direction: ltr;
  }

  .row :is(button, a) {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    min-height: 32px;
    padding: 0 0.875rem;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-weight: 500;
    text-decoration: none;
    cursor: pointer;
  }

  .row :is(button, a).primary {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent, var(--surface));
  }

  .row .link {
    padding: 0;
    border-color: transparent;
    background: none;
    color: var(--accent);
    font-weight: 400;
    text-decoration: underline;
  }

  .row button:disabled {
    opacity: var(--disabled-opacity);
  }

  .failure {
    color: var(--danger);
    overflow-wrap: anywhere;
  }
</style>
