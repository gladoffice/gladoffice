<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { htmlLang } from '@gladoffice/i18n'
  import type { OfficeFile } from '@gladoffice/platform'
  import { homeCategories, kindForFile, formatBytes } from '../file-kind'
  import { fileTile, icon } from '../icons'
  import { prefetchEditor } from '../prefetch'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { recent, workspace, createTab, openFile, openFiles } from '../lib/workspace.svelte'

  const platformName = (navigator as Navigator & { userAgentData?: { platform?: string } })
    .userAgentData?.platform
  const openShortcut = /Mac|iPhone|iPad|iPod/.test(platformName || navigator.platform)
    ? '⌘ O'
    : 'Ctrl+O'

  let query = $state('')
  const filtered = $derived(
    recent.files.filter((file) => file.name.toLowerCase().includes(query.trim().toLowerCase())),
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
  $effect(() => {
    const load = () => (shelf = import('./TemplateShelf.svelte'))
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
      <p class="eyebrow">{t('eyebrow')}</p>
      <h1>{t('heading')}</h1>
      <p class="subtitle">{t('slogan')}</p>
      <p class="subtitle-note">{t('sloganNote')}</p>
    </div>
    <button class="primary-button" onclick={() => openFiles()}
      >{@html icon('open')}{t('openFile')}<span class="keyboard-hint" aria-hidden="true"
        >{openShortcut}</span
      ></button
    >
  </div>
  <section aria-labelledby="new-heading">
    <div class="section-heading">
      <h2 id="new-heading">{t('startNew')}</h2>
      <span>{t('sixTools')}</span>
    </div>
    <div class="create-grid">
      {#each homeCategories as category (category.id)}
        {@const { id, kind } = category}
        <button
          class="create-card {id}"
          data-kind={id}
          aria-label={t(`action_${id}`)}
          onclick={() => create(category)}
          onpointerenter={() => prefetchEditor(kind, true)}
          onfocus={() => prefetchEditor(kind, true)}
          ><span class="file-icon">{@html fileTile(id)}</span><span class="card-title"
            >{t(`label_${id}`)}</span
          ><span class="card-description">{t(`description_${id}`)}</span><span class="card-action"
            >{t(`action_${id}`)}<span aria-hidden="true">↗</span></span
          ></button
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
      <label class="search-field"
        >{@html icon('search')}<input
          id="recent-search"
          type="search"
          placeholder={t('findRecent')}
          aria-label={t('findRecent')}
          bind:value={query}
        /></label
      >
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
  <div class="drop-hint">
    {@html icon('open')}
    <div><strong>{t('dropTitle')}</strong><span>{t('dropText')}</span></div>
    <button class="quiet-button" onclick={() => openFiles()}>{t('browseFiles')}</button>
  </div>
  <footer class="home-footer">
    <span class="privacy-indicator"><span aria-hidden="true">◉</span> {t('footerPrivacy')}</span>
    <span id="storage-note">{t('footerStorage')}</span>
    <span class="license-links"
      ><a href="./licenses/LICENSE" target="_blank" rel="noopener noreferrer">{t('licenses')}</a><a
        href="./licenses/NOTICE"
        target="_blank"
        rel="noopener noreferrer">{t('attribution')}</a
      ></span
    >
  </footer>
</section>
