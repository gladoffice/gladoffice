<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { X } from 'lucide'
  import { untrack } from 'svelte'
  import { htmlDir, htmlLang } from '@gladoffice/i18n'
  import { cutText } from '@gladoffice/platform/cut-text'
  import {
    MAX_PHONE_NOTES,
    onPhone,
    showOnPhone,
    startPhoneRemote,
    stopPhoneRemote,
    type PhoneEvent,
    type PhoneServer,
  } from '@gladoffice/platform/phone-remote'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { locale, t } from '../../i18n'
  import { qrSrc } from '../../utils/generated'
  import { clock, timeOfDay } from './clock'
  import type { PresenterSession } from './presenter-session.svelte'

  /**
   * The phone remote's panel in the presenter window (docs/spec/phone-remote.md). Its life is
   * the server's: it starts one when it appears and stops it when it goes.
   */
  let { session, close }: { session: PresenterSession; close: () => void } = $props()

  let root: HTMLElement
  let server = $state.raw<PhoneServer | null>(null)
  let phone = $state<'waiting' | 'on' | 'away'>('waiting')
  let problem = $state('')

  const shown = $derived({
    slide: t('Slide {n} of {count}', { n: session.show.index + 1, count: session.count }),
    notes: cutText(
      [
        session.page.notes,
        ...session.segments.map((segment) => `${clock(segment.start)} ${segment.notes ?? ''}`),
      ]
        .filter(Boolean)
        .join('\n\n'),
      MAX_PHONE_NOTES,
    ),
    elapsed: clock(session.elapsed),
    clock: timeOfDay(session.now, locale.current),
    black: session.tools.screen === 'black',
  })

  const explain = (error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error)
    if (reason === 'offline')
      return t('Work fully offline is on in Settings. Turn it off to use a phone as the remote.')
    if (reason === 'no-network') return t('This computer is on no network that a phone can reach.')
    console.error('GladOffice phone remote', error)
    return t('The phone remote could not start.')
  }

  /** counts the starts: an answer to an older one is dropped */
  let starts = 0
  const start = async (address?: string) => {
    const mine = ++starts
    // the button pressed goes with the old code: Esc must still find the panel
    root.focus()
    server = null
    phone = 'waiting'
    problem = ''
    const words = {
      lang: htmlLang(locale.current),
      dir: htmlDir(locale.current),
      next: t('Next'),
      back: t('Previous'),
      black: t('Black screen'),
      notes: t('Speaker notes'),
      lost: t(
        'No connection to the show. Trying again… If it stays away, scan the code on the computer again.',
      ),
      ended: t('This remote has ended. Scan the code on the computer to connect again.'),
      taken: t('Another phone is the remote. Choose “New code” on the computer to use this one.'),
    }
    try {
      const started = await startPhoneRemote(words, shown, address)
      if (mine === starts) server = started
    } catch (error) {
      if (mine === starts) problem = explain(error)
    }
  }

  const heard = (event: PhoneEvent) => {
    if (event === 'next') session.step('next')
    else if (event === 'back') session.step('previous')
    else if (event === 'black') session.tools.toggleScreen('black')
    else if (event === 'stopped') close()
    else phone = event
  }

  $effect(() =>
    untrack(() => {
      const deaf = onPhone(heard)
      void start()
      return () => {
        starts++
        deaf()
        void stopPhoneRemote()
      }
    }),
  )
  $effect(() => {
    showOnPhone(shown).catch((error: unknown) => console.error('GladOffice phone remote', error))
  })
</script>

<div
  bind:this={root}
  data-phone-remote
  role="dialog"
  aria-label={t('Phone remote')}
  tabindex="-1"
  class="phone-remote"
>
  <div class="head">
    <span class="title">{t('Phone remote')}</span>
    <button type="button" aria-label={t('Close')} title={t('Close')} onclick={close} class="close"
      ><Icon icon={X} size={14} /></button
    >
  </div>
  <div role="status">
    {#if problem}
      {problem}
    {:else if phone === 'on'}
      {t('Phone connected')}
    {:else if phone === 'away'}
      {t('The phone is away. It connects again when its page is open.')}
    {/if}
  </div>
  {#if server && phone === 'waiting'}
    <div>
      {t(
        'Scan the code with a phone on the same network, or type the address into its browser. It turns the slides and shows your notes.',
      )}
    </div>
    <img
      src={qrSrc({ kind: 'qr', text: server.url, color: '#000000', background: '#ffffff' })}
      alt={t('QR code')}
      class="code"
    />
    <div data-phone-address dir="ltr" class="address">{server.url}</div>
    {#if server.addresses.length > 1}
      <div role="group" aria-label={t('Network')} class="networks">
        {#each server.addresses as { name, address } (address)}
          <button
            type="button"
            aria-pressed={address === server.address}
            onclick={() => start(address)}
            class="action"><bdi>{address}</bdi> <bdi>({name})</bdi></button
          >
        {/each}
      </div>
    {/if}
    <div class="note">
      {t('Anyone who can watch this network can read your notes, so use one you trust.')}
    </div>
    <div class="note">
      {t(
        'If the phone cannot connect, allow GladOffice when the system’s firewall asks, or in its settings.',
      )}
    </div>
  {/if}
  {#if problem || phone !== 'waiting'}
    <button type="button" data-phone-new onclick={() => start(server?.address)} class="action"
      >{t('New code')}</button
    >
  {/if}
</div>

<style>
  .phone-remote {
    position: absolute;
    top: 3.5rem;
    inset-inline-end: 1rem;
    z-index: 1;
    display: flex;
    width: 20rem;
    max-width: calc(100% - 2rem);
    max-height: calc(100% - 4.5rem);
    flex-direction: column;
    gap: 0.75rem;
    overflow: auto;
    border: 1px solid var(--color-ink-700);
    border-radius: 0.5rem;
    background-color: var(--color-ink-900);
    padding: 1rem;
    font-size: 0.875rem;
    line-height: 1.4;
    box-shadow: 0 25px 50px -12px var(--ab-black-25);
    outline-style: none;
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .title {
    font-weight: 600;
  }

  .close {
    cursor: pointer;
    border-radius: 0.25rem;
    padding: 0.25rem;
  }

  [role='status']:empty {
    display: none;
  }

  .code {
    width: 13rem;
    align-self: center;
    /* scanners want a white margin of four modules; the picture has two */
    background-color: var(--color-show-white);
    padding: 0.5rem;
    border-radius: 0.25rem;
  }

  .address {
    font-family: ui-monospace, monospace;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .networks {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .action {
    cursor: pointer;
    align-self: flex-start;
    border-radius: 0.5rem;
    background-color: var(--color-ink-800);
    padding: 0.375rem 0.75rem;
    font-size: 0.75rem;
  }

  .action[aria-pressed='true'] {
    outline: 2px solid var(--color-brand-400);
  }

  @media (hover: hover) {
    .action:hover,
    .close:hover {
      background-color: var(--color-ink-700);
    }
  }

  .note {
    font-size: 0.75rem;
    color: var(--color-ink-300);
  }
</style>
