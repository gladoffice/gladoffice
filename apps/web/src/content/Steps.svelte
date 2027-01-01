<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { Check, ExternalLink, X } from 'lucide'
  import type { Publishing } from './publishing.svelte'
  import { t } from './strings'

  /** How far a published article is on its way to the website (docs/spec/site-content.md, 1, After publishing) */
  let {
    publishing,
    address,
    onclose,
  }: {
    publishing: Publishing
    /** none while it is not known */
    address: string | undefined
    onclose: () => void
  } = $props()

  const steps = ['saved', 'building', 'live'] as const
  const names = { saved: 'savedStep', building: 'buildingStep', live: 'liveStep' } as const
  const at = $derived(steps.findIndex((each) => each === publishing.step))
  const live = $derived(publishing.step === 'live')

  let pointed = $state(false)
  let focused = $state(false)
  // it lies over the settings: it leaves once it said all, but not from under a hand
  $effect(() => {
    if (!live && publishing.step !== 'later') return
    if (pointed || focused) return
    const timer = setTimeout(onclose, 6000)
    return () => clearTimeout(timer)
  })
</script>

<div
  class="steps"
  role="status"
  onpointerenter={() => (pointed = true)}
  onpointerleave={() => (pointed = false)}
  onfocusin={() => (focused = true)}
  onfocusout={() => (focused = false)}
  data-content-steps={publishing.step}
>
  <button
    type="button"
    class="button quiet icon close"
    aria-label={t('close')}
    title={t('close')}
    onclick={onclose}><Icon icon={X} size={16} /></button
  >
  {#if publishing.step === 'later'}
    <p>{t('laterStep')}</p>
  {:else if publishing.step === 'failed'}
    <p>{t('failedStep')}</p>
    <a class="button" href={publishing.page} target="_blank" rel="noopener noreferrer"
      >{t('seeBuild')}<Icon icon={ExternalLink} size={15} /></a
    >
  {:else}
    <ol>
      {#each steps as each, i (each)}
        {@const done = i < at || i === 0 || live}
        <li class:done class:now={!done && i === Math.max(at, 1)}>
          <span aria-hidden="true"
            >{#if done}<Icon icon={Check} size={13} strokeWidth={3} />{/if}</span
          >{t(each === 'building' && done ? 'builtStep' : names[each])}
        </li>
      {/each}
    </ol>
    {#if live && address}
      <a class="button" href={address} target="_blank" rel="noopener noreferrer"
        >{t('viewOnSite')}<Icon icon={ExternalLink} size={15} /></a
      >
    {:else if !live}
      <p class="note">{t('goOnWriting')}</p>
    {/if}
  {/if}
</div>

<style>
  .steps {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    box-sizing: border-box;
    width: min(320px, calc(100vw - 24px));
    padding: var(--space-5);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .steps .close {
    position: absolute;
    top: 6px;
    inset-inline-end: 6px;
  }
  p {
    margin: 0;
    padding-inline-end: 28px;
  }
  ol {
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--text-secondary);
  }
  li span {
    display: grid;
    flex: none;
    box-sizing: border-box;
    width: 20px;
    height: 20px;
    border: 1.5px solid var(--border-strong);
    border-radius: 50%;
    place-items: center;
  }
  .done {
    color: var(--text);
  }
  .done span {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .now {
    color: var(--text);
    font-weight: 600;
  }
  .now span {
    border-color: var(--accent);
    border-inline-end-color: transparent;
    animation: turn 1s linear infinite;
  }
  @keyframes turn {
    to {
      rotate: 1turn;
    }
  }
</style>
