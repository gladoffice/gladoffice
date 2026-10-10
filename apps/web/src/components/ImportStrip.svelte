<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- What opening a .pptx found, above the Slides editor (docs/spec/editors.md). -->
<script lang="ts">
  import { icon } from '../icons'
  import { importStrip, readableList } from '../import-report'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { reopenSlides, type Tab } from '../lib/workspace.svelte'

  let { tab }: { tab: Tab } = $props()
  const strip = $derived(importStrip(tab.importSummary))
  let open = $state(false)
  let closed = $state(false)
  const list = (items: string[]) => readableList(currentLang(), items)
</script>

{#if strip && !closed}
  <div
    class="import-strip"
    class:import-strip-compat={strip.kind === 'compat'}
    role="region"
    aria-label={t('importStripLabel')}
    data-import-strip={strip.kind}
  >
    <div class="import-strip-row">
      <span class="import-strip-icon" aria-hidden="true">{@html icon('info')}</span>
      <p>
        {#if strip.kind === 'compat'}
          {strip.features.length
            ? t('importCompat', {
                features: list(strip.features.map((key) => t(key))),
              })
            : t('importCompatChosen')}
        {:else}
          {strip.details.length || strip.fonts.length ? t('importImported') : t('importOpened')}
        {/if}
      </p>
      {#if strip.kind === 'imported'}
        {#if strip.details.length || strip.fonts.length}
          <button class="quiet-button" aria-expanded={open} onclick={() => (open = !open)}
            >{open ? t('importHideDetails') : t('importDetails')}</button
          >
        {/if}
        <button class="quiet-button" onclick={() => void reopenSlides(tab, 'compat')}
          >{t('importOpenCompat')}</button
        >
      {:else}
        <button class="quiet-button" onclick={() => void reopenSlides(tab, 'new')}
          >{strip.features.length ? t('importOpenNewAnyway') : t('importOpenNew')}</button
        >
      {/if}
      <button class="icon-button" aria-label={t('dismiss')} onclick={() => (closed = true)}
        >{@html icon('close')}</button
      >
    </div>
    {#if open}
      <ul class="import-strip-details">
        {#each strip.details as detail (detail.key)}
          <li>
            <span>{t(detail.key)}</span>
            <span class="import-strip-slides"
              >{t('importSlideList', {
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
