<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '@gladoffice/ui/form-controls.css'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ChevronDown, ExternalLink, FileText, Images, Newspaper } from 'lucide'
  import type { Snippet } from 'svelte'

  /** The website that is open: its contents at the side, a view beside them (docs/spec/site-content.md, 1) */
  let {
    site,
    contents = [],
    children,
  }: {
    /** none on the start screen, and none where the view takes the whole width */
    site?: { name: string; address?: string } | undefined
    contents?: {
      label: string
      kind: 'articles' | 'page' | 'media'
      href: string
      current?: boolean
    }[]
    children: Snippet
  } = $props()

  const icons = { articles: Newspaper, page: FileText, media: Images }
  const current = $derived(contents.find((each) => each.current))
  let open = $state(false)
</script>

<section class="cms gladoffice-form" data-content>
  {#if site}
    <nav aria-label="Website" class:open>
      <div class="site">
        <strong>{site.name}</strong>
        {#if site.address}
          <a href="https://{site.address}" target="_blank" rel="noopener noreferrer"
            >{site.address}<Icon icon={ExternalLink} size={13} /></a
          >
        {/if}
      </div>
      <button type="button" class="where" aria-expanded={open} onclick={() => (open = !open)}
        >{current?.label}<Icon icon={ChevronDown} size={18} /></button
      >
      <div class="places">
        <ul>
          {#each contents as each (each.href)}
            <li class:apart={each.kind === 'media'}>
              <a href={each.href} aria-current={each.current ? 'page' : undefined}
                ><Icon icon={icons[each.kind]} size={18} strokeWidth={1.75} />{each.label}</a
              >
            </li>
          {/each}
        </ul>
        <div class="leave">
          <a href="#/content">All websites</a>
          <a href="#/home">Back to Home</a>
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
    .field {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    .label {
      font-weight: 500;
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
    li a {
      min-height: 44px;
      box-sizing: border-box;
    }
    .view {
      flex: none;
      overflow: visible;
    }
    .cms :global(:is(.button, input:not([type='checkbox']), [role='combobox'])) {
      min-height: 44px;
    }
    .cms :global(.button.icon) {
      width: 44px;
    }
    .cms :global(h1) {
      font-size: 24px;
    }
  }
</style>
