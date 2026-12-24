<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { contentFrame } from '@gladoffice/ui/content-frame'
  import type { Strings } from './i18n'

  /**
   * A notebook's cells (docs/spec/viewers.md, Notebook). The HTML is our own rendering:
   * text escaped, Markdown sanitized without styles, pictures as data URLs, HTML outputs in
   * sandboxed frames on the content origin that run no script but its own.
   */
  let { html, empty, strings }: { html: string; empty: boolean; strings: Strings } = $props()

  /** each HTML output's frame shows its page from the content origin (architecture.md, Outside content) */
  function outputFrames(root: HTMLElement) {
    void html
    const stops = Array.from(root.querySelectorAll<HTMLIFrameElement>('iframe[data-nb-page]')).map(
      (frame) => contentFrame('show', { html: frame.dataset.nbPage ?? '' })(frame),
    )
    return () => stops.forEach((stop) => stop())
  }
</script>

<!-- a scrolling region takes focus so the keys scroll it (WCAG 2.1.1) -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="vn-notebook"
  role="document"
  tabindex="0"
  aria-label={strings.notebook}
  data-notebook
  {@attach outputFrames}
>
  {#if empty}<p class="vn-empty">{strings.emptyNotebook}</p>{/if}
  <!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitized in render.ts -->
  {@html trustedHtml(html)}
</div>

<style>
  .vn-notebook {
    max-width: 1000px;
    margin: 0 auto;
    padding: var(--space-4);
    color: var(--text);
    line-height: 1.55;
  }
  .vn-empty {
    color: var(--text-muted);
  }
  .vn-notebook :global(.nb-cell) {
    margin: 0 0 var(--space-4);
  }
  .vn-notebook :global(.nb-input),
  .vn-notebook :global(.nb-result) {
    display: grid;
    grid-template-columns: 80px minmax(0, 1fr);
    gap: var(--space-2);
  }
  .vn-notebook :global(.nb-prompt) {
    color: var(--text-muted);
    font: var(--text-xs) / 1.6 var(--font-mono);
    text-align: right;
    padding-top: var(--space-2);
  }
  .vn-notebook:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .vn-notebook :global(pre),
  .vn-notebook :global(code) {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }
  .vn-notebook :global(.nb-source) {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    overflow: auto;
  }
  .vn-notebook :global(.nb-outputs) {
    margin-top: var(--space-1);
  }
  .vn-notebook :global(.nb-outputs > pre) {
    margin: var(--space-1) 0 0 88px;
  }
  .vn-notebook :global(.nb-text) {
    margin: 0;
    padding: var(--space-1) 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .vn-notebook :global(.nb-stderr),
  .vn-notebook :global(.nb-error) {
    background: var(--danger-bg);
  }
  .vn-notebook :global(.nb-error) {
    padding: var(--space-2);
  }
  .vn-notebook :global(.nb-picture) {
    max-width: 100%;
    height: auto;
  }
  .vn-notebook :global(iframe.nb-html) {
    display: block;
    width: 100%;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    resize: vertical;
  }
  .vn-notebook :global(.nb-raw) {
    white-space: pre-wrap;
  }
  .vn-notebook :global(.nb-markdown img) {
    max-width: 100%;
  }
  .vn-notebook :global(.nb-markdown a) {
    color: var(--color-brand-secondary);
  }
  .vn-notebook :global(.nb-markdown table) {
    border-collapse: collapse;
  }
  .vn-notebook :global(.nb-markdown th),
  .vn-notebook :global(.nb-markdown td) {
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border);
  }
  .vn-notebook :global(.tok-keyword) {
    color: var(--kind-image-accent);
  }
  .vn-notebook :global(.tok-string),
  .vn-notebook :global(.tok-string2) {
    color: var(--success);
  }
  .vn-notebook :global(.tok-comment) {
    color: var(--text-muted);
    font-style: italic;
  }
  .vn-notebook :global(.tok-number),
  .vn-notebook :global(.tok-bool),
  .vn-notebook :global(.tok-atom) {
    color: var(--kind-design-accent);
  }
  .vn-notebook :global(.tok-definition),
  .vn-notebook :global(.tok-function) {
    color: var(--color-brand-secondary);
  }
  .vn-notebook :global(.tok-typeName),
  .vn-notebook :global(.tok-className) {
    color: var(--kind-slides-accent);
  }
  .vn-notebook :global(.ansi-black),
  .vn-notebook :global(.ansi-white) {
    color: var(--text-secondary);
  }
  .vn-notebook :global(.ansi-red) {
    color: var(--danger);
  }
  .vn-notebook :global(.ansi-green) {
    color: var(--success);
  }
  .vn-notebook :global(.ansi-yellow) {
    color: var(--kind-design-accent);
  }
  .vn-notebook :global(.ansi-blue) {
    color: var(--color-brand-secondary);
  }
  .vn-notebook :global(.ansi-magenta) {
    color: var(--kind-image-accent);
  }
  .vn-notebook :global(.ansi-cyan) {
    color: var(--brand-sky);
  }
  .vn-notebook :global(.ansi-bg-red) {
    background: var(--danger-bg);
  }
  .vn-notebook :global(.ansi-bg-green) {
    background: var(--success-bg);
  }
  .vn-notebook :global([class*='ansi-bg-']:not(.ansi-bg-red, .ansi-bg-green)) {
    background: var(--surface-subtle);
  }
  .vn-notebook :global(.ansi-bold) {
    font-weight: 700;
  }
  @media (max-width: 600px) {
    .vn-notebook :global(.nb-input),
    .vn-notebook :global(.nb-result) {
      grid-template-columns: 1fr;
    }
    .vn-notebook :global(.nb-prompt) {
      text-align: left;
    }
    .vn-notebook :global(.nb-outputs > pre) {
      margin-left: 0;
    }
  }
</style>
