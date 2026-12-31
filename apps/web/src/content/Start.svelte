<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { Check, ChevronRight, ExternalLink, Globe, Plus } from 'lucide'
  import type { Snippet } from 'svelte'

  /** The websites of this device, and three steps to another one (docs/spec/site-content.md, 1, A) */
  let {
    known = [],
    step,
    found = [],
    looks,
  }: {
    known?: { name: string; address?: string; repository: string; opened: string }[]
    /** the step a new website is at; none while its steps are folded */
    step?: 1 | 2 | 3
    /** what the token opens */
    found?: { name: string; repository: string }[]
    /** a chosen repository that does not say what its content is: the search for its articles */
    looks?: Snippet
  } = $props()

  let token = $state('')
  let adding = $derived(!!step)
</script>

{#snippet site(name: string, below: string, opened?: string)}
  <span class="tile"><Icon icon={Globe} size={20} strokeWidth={1.75} /></span>
  <span class="name"><strong>{name}</strong><span class="note">{below}</span></span>
  {#if opened}<span class="note opened">{opened}</span>{/if}
  <Icon icon={ChevronRight} size={18} />
{/snippet}

{#snippet head(n: 1 | 2 | 3, title: string)}
  <span class="number" class:done={step! > n} aria-hidden="true">
    {#if step! > n}<Icon icon={Check} size={16} strokeWidth={2.5} />{:else}{n}{/if}
  </span>
  <h2>{title}</h2>
{/snippet}

<div class="start" data-content-open>
  <header>
    <h1 tabindex="-1">{known.length ? 'Your websites' : 'Edit your website'}</h1>
    {#if !known.length}
      <p>
        Write articles and change pictures here. When you publish, your website updates by itself.
      </p>
    {/if}
  </header>

  {#if known.length}
    <ul class="sites">
      {#each known as each (each.repository)}
        <li>
          <a href="#/content?repository={each.repository}"
            >{@render site(each.name, each.address ?? each.repository, each.opened)}</a
          >
        </li>
      {/each}
    </ul>
    {#if !adding}
      <button type="button" class="button add"><Icon icon={Plus} size={18} />Add a website</button>
    {/if}
  {/if}

  {#if adding}
    <ol>
      <li aria-current={step === 1 ? 'step' : undefined}>
        {@render head(1, 'Get a token from GitHub')}
        {#if step === 1}
          <div class="body">
            <p>
              GitHub keeps the files of your website. A token is a long password that lets
              GladOffice change them, and nothing else.
            </p>
            <a
              class="button primary"
              href="https://github.com/settings/personal-access-tokens/new?name=GladOffice&expires_in=366&contents=write"
              target="_blank"
              rel="noopener noreferrer">Open GitHub<Icon icon={ExternalLink} size={16} /></a
            >
            <p>On that page:</p>
            <ul class="there">
              <li>
                Under <b lang="en">Repository access</b> choose
                <b lang="en">Only select repositories</b>, then pick your website.
              </li>
              <li>
                At the bottom press <b lang="en">Generate token</b>, and once more to confirm.
              </li>
              <li>Copy the token. GitHub shows it only once.</li>
            </ul>
          </div>
        {/if}
      </li>
      <li aria-current={step === 2 ? 'step' : undefined}>
        {@render head(2, 'Paste it here')}
        {#if step! < 3}
          <div class="body">
            <input
              type="password"
              autocomplete="off"
              aria-label="Token"
              placeholder="github_pat_…"
              bind:value={token}
            />
            <label class="keep">
              <input type="checkbox" />
              <span
                >Remember it in this browser
                <span class="note">Not encrypted: leave this off on a computer you share.</span
                ></span
              >
            </label>
          </div>
        {:else}
          <p class="note body">
            GitHub accepted the token. <button type="button" class="link">Use another one</button>
          </p>
        {/if}
      </li>
      <li aria-current={step === 3 ? 'step' : undefined} class:later={step! < 3}>
        {@render head(3, 'Choose your website')}
        {#if step === 3}
          <div class="body">
            <ul class="sites">
              {#each found as each (each.repository)}
                <li>
                  <a href="#/content?repository={each.repository}"
                    >{@render site(each.name, each.repository)}</a
                  >
                </li>
              {/each}
            </ul>
            {@render looks?.()}
            <details>
              <summary>It is not in the list</summary>
              <div class="typed">
                <input
                  aria-label="Its name on GitHub"
                  placeholder="owner/name"
                  autocapitalize="none"
                  spellcheck="false"
                />
                <button type="button" class="button">Open</button>
              </div>
            </details>
          </div>
        {/if}
      </li>
    </ol>
  {/if}
</div>

<style>
  .start {
    display: flex;
    flex-direction: column;
    gap: 32px;
    box-sizing: border-box;
    max-width: 680px;
    margin: 0 auto;
    padding: 64px var(--space-6);
  }
  header p {
    max-width: 52ch;
    margin: var(--space-4) 0 0;
    color: var(--text-secondary);
    font-size: 16px;
  }
  h1 {
    font-size: 32px;
  }
  ol,
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .sites li + li {
    border-top: 1px solid var(--border);
  }
  .sites a {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    margin-inline: calc(-1 * var(--space-4));
    padding: 14px var(--space-4);
    border-radius: var(--radius-lg);
    color: inherit;
    text-decoration: none;
  }
  .sites a:hover {
    background: var(--hover);
  }
  .sites a > :global(svg) {
    flex: none;
    color: var(--text-secondary);
  }
  .sites a > :global(svg:dir(rtl)) {
    scale: -1 1;
  }
  .tile {
    display: grid;
    flex: none;
    width: 44px;
    height: 44px;
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
    color: var(--accent);
    place-items: center;
  }
  .name {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .name strong {
    font-size: 16px;
    font-weight: 600;
  }
  .add {
    align-self: flex-start;
  }
  ol > li {
    position: relative;
    display: grid;
    grid-template-columns: 32px 1fr;
    align-items: center;
    column-gap: var(--space-5);
    padding-bottom: 32px;
  }
  /* the way from one step to the next */
  ol > li:not(:last-child)::before {
    content: '';
    position: absolute;
    inset-block: 40px 8px;
    inset-inline-start: 15.5px;
    width: 1px;
    background: var(--border-strong);
  }
  .number {
    display: grid;
    box-sizing: border-box;
    width: 32px;
    height: 32px;
    border: 1px solid var(--border-strong);
    border-radius: 50%;
    font-weight: 600;
    place-items: center;
  }
  [aria-current] > .number {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
  }
  .number.done {
    border-color: transparent;
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
    color: var(--accent);
  }
  .later h2 {
    color: var(--text-secondary);
  }
  .body {
    display: flex;
    grid-column: 2;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-5);
    margin-top: var(--space-3);
    min-width: 0;
  }
  p.body {
    flex-direction: row;
    gap: var(--space-3);
    margin-top: 2px;
  }
  .body p {
    margin: 0;
  }
  .body > :is(.sites, input, details) {
    width: 100%;
  }
  .there {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin-top: calc(-1 * var(--space-3));
    padding-inline-start: 18px;
    list-style: disc;
  }
  .there b {
    padding: 1px 7px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface-subtle);
    font-weight: 500;
    white-space: nowrap;
  }
  .keep {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }
  .keep input {
    width: 16px;
    height: 16px;
    margin: 3px 0 0;
  }
  .keep .note {
    display: block;
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font-size: 13px;
    text-decoration: underline;
  }
  summary {
    color: var(--text-secondary);
  }
  .typed {
    display: flex;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }
  .typed input {
    flex: 1;
    min-width: 0;
  }
  @media (max-width: 760px) {
    .start {
      padding: 32px var(--space-5);
    }
    .opened {
      display: none;
    }
    ol > li {
      column-gap: var(--space-4);
    }
    .there b {
      white-space: normal;
    }
  }
</style>
