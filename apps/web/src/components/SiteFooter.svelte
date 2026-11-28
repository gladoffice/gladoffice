<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The site footer (docs/spec/shell.md, Site footer), on Home, the static pages and the
     style site; its CSS is src/site-footer.css. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { gladofficeLogo } from '../logo'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { licenceParts, type SiteFooterProps } from '../site-footer'

  let { home, links, licence, newTabHint, onHome }: SiteFooterProps = $props()
  const HINT = 'site-footer-new-tab'
</script>

<footer class="site-footer">
  <a
    class="site-footer-brand"
    href={home.href}
    data-file-href={home.fileHref}
    aria-label={home.label}
    aria-current={home.current ? 'page' : undefined}
    onclick={(event) => plainClick(event) && onHome?.(event)}>{@html trustedHtml(gladofficeLogo)}</a
  >
  <ul class="site-footer-links">
    {#each links as link (link.id)}
      <li>
        <a
          id="footer-{link.id}-link"
          href={link.href}
          data-file-href={link.fileHref}
          target={link.newTab ? '_blank' : undefined}
          rel={link.newTab ? 'noopener noreferrer' : undefined}
          aria-describedby={link.newTab ? HINT : undefined}
          aria-current={link.current ? 'page' : undefined}>{link.label}</a
        >
      </li>
    {/each}
  </ul>
  {#if licence}
    <p class="site-footer-licence">
      {#each licenceParts(licence) as part, i (i)}
        {#if typeof part === 'string'}{part}{:else}<a
            href={part.href}
            target={part.newTab ? '_blank' : undefined}
            rel={part.newTab ? 'noopener noreferrer' : undefined}
            aria-describedby={part.newTab ? HINT : undefined}>{part.label}</a
          >{/if}
      {/each}
    </p>
  {/if}
  <span class="site-footer-hint" id={HINT}>{newTabHint}</span>
</footer>
