<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- What opening a .pptx found, above the Slides editor (docs/spec/editors.md). -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { icon } from '../icons'
  import { importStrip, readableList } from '../import-report'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import type { Tab } from '../lib/workspace.svelte'

  let { tab }: { tab: Tab } = $props()
  const strip = $derived(
    importStrip(tab.importSummary, tab.kind === 'design' ? 'design' : 'slides'),
  )
  let open = $state(false)
  let closed = $state(false)
  const list = (items: string[]) => readableList(currentLang(), items)
</script>

{#if strip && !closed}
  <div
    class="import-strip"
    role="region"
    aria-label={t(strip.label.key, strip.label.values)}
    data-import-strip
  >
    <div class="import-strip-row">
      <span class="import-strip-icon" aria-hidden="true">{@html trustedHtml(icon('info'))}</span>
      <p>{t(strip.headline.key, strip.headline.values)}</p>
      <button class="quiet-button" aria-expanded={open} onclick={() => (open = !open)}
        >{open ? t('importHideDetails') : t('importDetails')}</button
      >
      <button class="icon-button" aria-label={t('dismiss')} onclick={() => (closed = true)}
        >{@html trustedHtml(icon('close'))}</button
      >
    </div>
    {#if open}
      <ul class="import-strip-details">
        {#each strip.details as detail (detail.key)}
          <li>
            <span>{t(detail.key)}</span>
            <span class="import-strip-slides"
              >{t(strip.listKey, {
                list: list(detail.slides.map((n) => n.toLocaleString(currentLang()))),
              })}</span
            >
          </li>
        {/each}
        {#if strip.fonts.length}
          <li data-import-fonts>
            <span>{t('importFonts')}</span>
            <span class="import-strip-slides">{list(strip.fonts)}</span>
          </li>
        {/if}
      </ul>
    {/if}
  </div>
{/if}
