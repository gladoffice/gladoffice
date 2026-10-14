<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { htmlLang } from '@gladoffice/i18n'
  import type { OfficeFile } from '@gladoffice/platform'
  import { homeCategories, kindForFile, formatBytes } from '../file-kind'
  import { fileTile, icon } from '../icons'
  import { prefetchEditor } from '../prefetch'
  import { templateCounts } from '../template-counts'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import {
    clearRecent,
    recent,
    workspace,
    createTab,
    openFile,
    openFiles,
  } from '../lib/workspace.svelte'

  const platformName = (navigator as Navigator & { userAgentData?: { platform?: string } })
    .userAgentData?.platform
  const openShortcut = /Mac|iPhone|iPad|iPod/.test(platformName || navigator.platform)
    ? '⌘ O'
    : 'Ctrl+O'

  let query = $state('')
  const filtered = $derived(
    recent.files.filter((file) => file.name.toLowerCase().includes(query.trim().toLowerCase())),
  )
  // files an open tab shows stay in the list (docs/spec/shell.md, Recent files)
  const clearable = $derived(
    recent.files.some((file) => !workspace.tabs.some((tab) => tab.file?.id === file.id)),
  )
  const dates = $derived(
    new Intl.DateTimeFormat(htmlLang(currentLang()), { month: 'short', day: 'numeric' }),
  )

  function create({ id, kind, blank }: (typeof homeCategories)[number]): void {
    if (blank)
      createTab(kind, undefined, undefined, true, undefined, {
        ...blank,
        name: t(`untitled_${id}`),
      })
    else createTab(kind)
  }
  const kindOf = (file: OfficeFile) => kindForFile(file) ?? 'code'

  // The template shelf is a separate chunk, fetched once the page is idle.
  let shelf = $state<Promise<typeof import('./TemplateShelf.svelte')>>()
  let counts = $state<Partial<Record<string, number>>>({})
  const number = $derived(new Intl.NumberFormat(htmlLang(currentLang())))
  $effect(() => {
    const load = () => {
      shelf = import('./TemplateShelf.svelte')
      // the catalogue the shelf loads also gives the cards their template counts
      void import('@gladoffice/templates').then(
        ({ templateLibrary }) => (counts = templateCounts(templateLibrary.index)),
      )
    }
    if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 2000 })
    else setTimeout(load, 200)
  })
</script>

<section
  id="home-panel"
  aria-label={t('home')}
  class="home-panel"
  hidden={workspace.active !== 'home'}
>
  <div class="home-heading">
    <div>
      <h1>{t('slogan')}</h1>
      <p class="subtitle">{t('sloganNote')}</p>
    </div>
    <button class="primary-button" onclick={() => openFiles()}
      >{@html icon('open')}{t('openFile')}<span class="keyboard-hint" aria-hidden="true"
        >{openShortcut}</span
      ></button
    >
  </div>
  <section class="create-section" aria-label={t('startNew')}>
    <div class="create-grid">
      {#each homeCategories as category (category.id)}
        {@const { id, kind, formats } = category}
        <button
          class="create-card {id}"
          data-kind={id}
          aria-label={t(`action_${id}`)}
          onclick={() => create(category)}
          onpointerenter={() => prefetchEditor(kind, true)}
          onfocus={() => prefetchEditor(kind, true)}
          ><span class="file-icon">{@html fileTile(id)}</span><span class="card-title"
            >{t(`label_${id}`)}</span
          ><span class="card-description">{t(`description_${id}`)}</span><span class="card-formats"
            >{formats.join(' ')}</span
          >{#if counts[id]}<span class="card-templates"
              >{t('templateCount', { n: number.format(counts[id]) })}</span
            >{/if}</button
        >
      {/each}
    </div>
  </section>
  {#await shelf then module}
    {#if module}<module.default />{/if}
  {/await}
  <section class="recent-section" aria-labelledby="recent-heading">
    <div class="section-heading">
      <h2 id="recent-heading">
        {t('recentFiles')}
        <span id="recent-count" class="count">{recent.files.length || ''}</span>
      </h2>
      <div class="recent-tools">
        <label class="search-field"
          >{@html icon('search')}<input
            id="recent-search"
            type="search"
            placeholder={t('findRecent')}
            aria-label={t('findRecent')}
            bind:value={query}
          /></label
        >
        {#if clearable}
          <button class="quiet-button" onclick={() => void clearRecent()}
            >{t('clearHistory')}</button
          >
        {/if}
      </div>
    </div>
    <div id="recent-list" aria-live="polite">
      {#if !recent.loaded}
        <p class="loading-recents">{t('loadingFiles')}</p>
      {:else if recent.unavailable}
        {t('recentUnavailable')}
      {:else if !filtered.length}
        <div class="empty-recents">
          {@html icon(query ? 'search' : 'docs')}<strong
            >{t(query ? 'noMatches' : 'emptyTitle')}</strong
          ><span>{t(query ? 'tryAnotherName' : 'emptyText')}</span>
        </div>
      {:else}
        <ul class="recent-files">
          {#each filtered as file (file.id)}
            <li>
              <button
                class="recent-file {kindOf(file)}"
                onclick={() => openFile(file)}
                onpointerenter={() => prefetchEditor(kindOf(file), true)}
                >{@html fileTile(kindOf(file))}<span class="recent-file-name">{file.name}</span
                ><span class="recent-file-meta"
                  >{t(`label_${kindOf(file)}`)} · {formatBytes(
                    file.bytes.byteLength,
                    htmlLang(currentLang()),
                  )}</span
                ><span class="recent-file-date">{dates.format(file.lastModified)}</span></button
              >
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  </section>
  <!-- The whole hint browses for files, not only its button-like label. -->
  <button
    class="drop-hint"
    aria-label={t('browseFiles')}
    aria-describedby="drop-hint-text"
    onclick={() => openFiles()}
  >
    {@html icon('open')}
    <span id="drop-hint-text" class="drop-hint-text"
      ><strong>{t('dropTitle')}</strong><span>{t('dropText')}</span></span
    >
    <span class="drop-hint-action quiet-button">{t('browseFiles')}</span>
  </button>
</section>
