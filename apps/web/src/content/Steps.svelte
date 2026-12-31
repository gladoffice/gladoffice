<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { Check, ExternalLink, X } from 'lucide'

  /** How far a published article is on its way to the website (docs/spec/site-content.md, 1, After publishing) */
  let {
    step,
    address,
  }: {
    step: 'saved' | 'building' | 'live'
    /** none while it is not known */
    address?: string
  } = $props()

  const steps = ['saved', 'building', 'live'] as const
  const names = {
    saved: 'Saved',
    building: 'The website is being built',
    live: 'On the website',
  }
  const at = $derived(steps.indexOf(step))
</script>

<div class="steps" role="status" data-content-steps={step}>
  <button type="button" class="button quiet icon close" aria-label="Close"
    ><Icon icon={X} size={16} /></button
  >
  <ol>
    {#each steps as each, i (each)}
      {@const done = i < at || step === 'live'}
      <li class:done class:now={i === at && !done}>
        <span aria-hidden="true"
          >{#if done}<Icon icon={Check} size={13} strokeWidth={3} />{/if}</span
        >{each === 'building' && done ? 'Website built' : names[each]}
      </li>
    {/each}
  </ol>
  {#if step === 'live' && address}
    <a class="button" href="https://{address}" target="_blank" rel="noopener noreferrer"
      >View on the website<Icon icon={ExternalLink} size={15} /></a
    >
  {:else}
    <p class="note">You can go on writing or close this page.</p>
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
  .close {
    position: absolute;
    top: 6px;
    inset-inline-end: 6px;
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
