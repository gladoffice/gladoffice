<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  export interface Content {
    label: string
    kind: 'articles' | 'page' | 'media'
    href: string
    current: boolean
  }
  export interface Group {
    label: string
    items: (Content | Group)[]
  }
</script>

<script lang="ts">
  import '@gladoffice/ui/form-controls.css'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ChevronDown, ExternalLink, FileText, Images, Newspaper } from 'lucide'
  import type { Snippet } from 'svelte'
  import '../i18n/en-late'
  import { t as shellText } from '../i18n/runtime.svelte'
  import { t } from './strings'

  /** The website that is open: its contents at the side, a view beside them (docs/spec/site-content.md, 1) */
  let {
    site,
    contents = [],
    children,
  }: {
    /** none on the start screen, and none where the view takes the whole width */
    site?: { name: string; address?: string } | undefined
    contents?: (Content | Group)[]
    children: Snippet
  } = $props()

  const icons = { articles: Newspaper, page: FileText, media: Images }
  const all = (list: (Content | Group)[]): Content[] =>
    list.flatMap((each) => ('items' in each ? all(each.items) : [each]))
  const current = $derived(all(contents).find((each) => each.current))
  let open = $state(false)
  $effect(() => {
    void current?.href
    open = false
  })
</script>

{#snippet list(items: (Content | Group)[])}
  <ul>
    {#each items as each, i (i)}
      {#if 'items' in each}
        <li>
          <span class="group">{each.label}</span>
          {@render list(each.items)}
        </li>
      {:else}
        <li class:apart={each.kind === 'media' && all(items)[i - 1]?.kind !== 'media'}>
          <a href={each.href} aria-current={each.current ? 'page' : undefined}
            ><Icon icon={icons[each.kind]} size={18} strokeWidth={1.75} />{each.label}</a
          >
        </li>
      {/if}
    {/each}
  </ul>
{/snippet}

<section class="cms gladoffice-form" aria-label={t('title')} data-content>
  {#if site}
    <nav aria-label={t('contents')} class:open>
      <div class="site">
        <strong>{site.name}</strong>
        {#if site.address}
          <a href={site.address} target="_blank" rel="noopener noreferrer"
            >{site.address.replace(/^https?:\/\/|\/$/g, '')}<Icon
              icon={ExternalLink}
              size={13}
            /></a
          >
        {/if}
      </div>
      <button type="button" class="where" aria-expanded={open} onclick={() => (open = !open)}
        >{current?.label ?? t('contents')}<Icon icon={ChevronDown} size={18} /></button
      >
      <div class="places">
        {@render list(contents)}
        <div class="leave">
          <a href="#/content">{t('allSites')}</a>
          <a href="#/home">{shellText('backToHome')}</a>
        </div>
      </div>
    </nav>
  {/if}
  <div class="view">{@render children()}</div>
</section>

<style>
  .cms {
    --accent: var(--kind-web-accent);
    --accent-dark: var(--kind-web-accent-hover);
    --on-accent: var(--kind-web-on-accent);
    --text-md: 14px;
    --control-height: 36px;
    display: flex;
    height: 100%;
    background: var(--surface);
    color: var(--text);
    font: var(--text-md) / 1.5 var(--font-ui);
  }
  nav {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: var(--space-6);
    box-sizing: border-box;
    width: 244px;
    padding: var(--space-6) var(--space-4) var(--space-5);
    overflow: auto;
    background: var(--surface-subtle);
  }
  .site {
    display: flex;
    flex-direction: column;
    padding: 0 var(--space-4);
    overflow-wrap: anywhere;
  }
  .site strong {
    font-size: 16px;
    font-weight: 600;
  }
  .site a,
  .leave a {
    color: var(--text-secondary);
    font-size: 13px;
    text-decoration: none;
  }
  .site a :global(svg) {
    margin-inline-start: 4px;
    vertical-align: -1px;
  }
  .site a:hover,
  .leave a:hover {
    color: var(--text);
    text-decoration: underline;
  }
  .places {
    display: flex;
    flex: 1;
    flex-direction: column;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li.apart {
    margin-top: var(--space-5);
  }
  .group {
    display: block;
    padding: var(--space-4) var(--space-4) var(--space-2);
    color: var(--text-secondary);
    font-size: 13px;
  }
  li ul {
    padding-inline-start: var(--space-3);
  }
  li a {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: 8px var(--space-4);
    border-radius: var(--radius-md);
    color: inherit;
    text-decoration: none;
  }
  li a :global(svg) {
    flex: none;
    color: var(--text-secondary);
  }
  li a:hover {
    background: var(--hover-overlay);
  }
  li a[aria-current] {
    background: var(--bg-selected);
    font-weight: 600;
  }
  li a[aria-current] :global(svg) {
    color: var(--accent);
  }
  .leave {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin-top: auto;
    padding: var(--space-6) var(--space-4) 0;
  }
  .where {
    display: none;
  }
  .view {
    flex: 1;
    min-width: 0;
    overflow: auto;
  }

  .cms :global {
    :is(h1, h2):focus {
      outline: none;
    }
    h1 {
      margin: 0;
      font-size: 28px;
      font-weight: 650;
      letter-spacing: -0.02em;
      line-height: 1.2;
      overflow-wrap: anywhere;
    }
    h2 {
      margin: 0;
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.01em;
      line-height: 1.35;
    }
    .button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-3);
      box-sizing: border-box;
      min-height: 36px;
      padding: 0 14px;
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      background: var(--surface);
      color: var(--text);
      font-weight: 500;
      text-decoration: none;
      white-space: nowrap;
    }
    .button:hover:not(:disabled) {
      background: var(--hover);
    }
    .button.primary {
      border-color: var(--accent);
      background: var(--accent);
      color: var(--on-accent);
    }
    .button.primary:hover:not(:disabled) {
      background: var(--accent-dark);
    }
    /* without a frame: an icon, or an action that waits to be needed */
    .button.quiet {
      border-color: transparent;
      background: none;
    }
    .button.quiet:hover:not(:disabled) {
      background: var(--hover-overlay);
    }
    .button.icon {
      width: 36px;
      padding: 0;
    }
    .button[aria-pressed='true'] {
      background: var(--bg-selected);
    }
    .link {
      align-self: flex-start;
      padding: 0;
      border: 0;
      background: none;
      color: var(--accent);
      text-align: start;
      text-decoration: underline;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    :is(.label, .field > label, legend) {
      font-weight: 500;
    }
    .code {
      font-family: var(--font-mono);
      line-height: 1.5;
    }
    /* a text of the website has a direction of its own */
    :is(pre, input, textarea, .ProseMirror :is(p, h1, h2, h3, h4)) {
      unicode-bidi: plaintext;
    }
    .failure {
      margin: 0;
      color: var(--danger);
      overflow-wrap: anywhere;
    }
    .note {
      margin: 0;
      color: var(--text-secondary);
      font-size: 13px;
    }
    .search {
      position: relative;
      display: flex;
      flex: 1;
    }
    .search svg {
      position: absolute;
      inset-block: 0;
      inset-inline-start: 11px;
      margin: auto 0;
      color: var(--text-secondary);
      pointer-events: none;
    }
    .search input {
      width: 100%;
      padding-inline-start: 36px;
    }
    .state {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      color: var(--text-secondary);
      font-size: 13px;
      white-space: nowrap;
    }
    .state::before {
      content: '';
      flex: none;
      box-sizing: border-box;
      width: 8px;
      height: 8px;
      border: 1.5px solid currentColor;
      border-radius: 50%;
    }
    .state.live::before {
      border-color: var(--success);
      background: var(--success);
    }
    .state.changed::before {
      border-color: var(--warning);
      background: linear-gradient(90deg, var(--warning) 50%, transparent 50%);
    }
  }

  @media (max-width: 760px) {
    .cms {
      flex-direction: column;
      overflow: auto;
    }
    nav {
      display: grid;
      grid-template-columns: 1fr auto;
      align-items: center;
      gap: 0 var(--space-4);
      width: auto;
      padding: var(--space-3) var(--space-5);
      overflow: visible;
    }
    .site {
      padding: 0;
    }
    .site strong {
      font-size: 15px;
    }
    .where {
      display: flex;
      align-items: center;
      gap: var(--space-2);
      min-height: 44px;
      padding: 0 var(--space-3);
      border: 0;
      border-radius: var(--radius-md);
      background: none;
      font-weight: 600;
    }
    nav:not(.open) .places {
      display: none;
    }
    .places {
      grid-column: 1 / -1;
      padding-block: var(--space-3);
    }
    .view {
      flex: none;
      overflow: visible;
    }
    .cms :global(h1) {
      font-size: 24px;
    }
  }
  /* a finger needs 44 px, on a tablet too */
  @media (max-width: 760px), (pointer: coarse) {
    li a {
      min-height: 44px;
      box-sizing: border-box;
    }
    .leave {
      gap: 0;
    }
    .leave a {
      align-content: center;
      min-height: 44px;
    }
    .cms
      :global(
        :is(
          .button,
          input:not([type='checkbox'], [type='radio']),
          label:has(> [type='radio']),
          [role='combobox']
        )
      ) {
      min-height: 44px;
    }
    .cms :global(.button.icon) {
      width: 44px;
    }
  }
</style>
