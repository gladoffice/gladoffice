<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { htmlLang, platformShortcuts } from '@gladoffice/i18n'
  import type { OfficeFile } from '@gladoffice/platform'
  import {
    bubbleLines,
    dropFormats,
    homeCategories,
    kindForFile,
    formatBytes,
    gladKind,
    tileKind,
    readHashRoute,
  } from '../file-kind'
  import { fileTile, icon } from '../icons'
  import { prefetchEditor } from '../prefetch'
  import { newRoute } from '../new-links'
  import { templateCounts } from '../template-counts'
  import { orderRecent } from '../recent-order'
  import { designThumbnails, hasThumbnail } from '../thumbnails'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { sitePagePath } from '../site-links'
  import {
    clearRecent,
    forgetRecent,
    recent,
    setRecentSort,
    toggleStar,
    workspace,
    createTab,
    openFile,
    openFiles,
  } from '../lib/workspace.svelte'
  import DesignSizes from './DesignSizes.svelte'
  import { openMusicLibrary } from '../lib/music-library.svelte'
  import { createNew } from '../lib/new-link.svelte'
  import { dismissInstallHint, install, installHintShown } from '../lib/install.svelte'
  import { ui } from '../lib/ui.svelte'

  const platformName = (navigator as Navigator & { userAgentData?: { platform?: string } })
    .userAgentData?.platform
  const openShortcut = $derived(
    platformShortcuts(
      '⌘O',
      currentLang(),
      /Mac|iPhone|iPad|iPod/.test(platformName || navigator.platform),
    ),
  )

  let query = $state('')
  const filtered = $derived(
    orderRecent(
      recent.files.filter((file) => file.name.toLowerCase().includes(query.trim().toLowerCase())),
      { sort: recent.sort, starred: recent.starred, lang: htmlLang(currentLang()) },
    ),
  )
  // files an open tab shows, and starred files, stay in the list (docs/spec/shell.md, Recent files)
  const isOpen = (file: OfficeFile) => workspace.tabs.some((tab) => tab.file?.id === file.id)
  const clearable = $derived(
    recent.files.some((file) => !isOpen(file) && !recent.starred.includes(file.id)),
  )
  const starIcon =
    '<svg class="icon" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>'

  // Design thumbnails, drawn after Home has painted, one at a time (docs/spec/shell.md).
  let thumbs = $state<Record<string, string>>({})
  let sizesOpen = $state(false)
  let idle = $state(false)
  $effect(() => {
    if (!idle || !recent.loaded || workspace.active !== 'home') return
    const files = recent.files
    const thumbnails = designThumbnails()
    void thumbnails.prune(files.map((file) => file.id))
    // a Slides deck keeps its tile: its slides draw from masters only its editor has
    for (const file of files.filter((entry) => hasThumbnail(entry) && kindOf(entry) === 'design'))
      void thumbnails.get(file).then((url) => {
        if (url && thumbs[file.id] !== url) thumbs[file.id] = url
      })
  })
  const dates = $derived(
    new Intl.DateTimeFormat(htmlLang(currentLang()), { month: 'short', day: 'numeric' }),
  )

  const kindOf = (file: OfficeFile) => kindForFile(file) ?? 'code'
  /** a website or app shows Website & App's tile (docs/spec/shell.md, Kind colours) */
  const tileOf = (file: OfficeFile) =>
    tileKind(kindOf(file), kindOf(file) === 'design' ? gladKind(file.bytes) : undefined)

  // The template shelf is a separate chunk, fetched once the page is idle.
  let shelf = $state<Promise<typeof import('./TemplateShelf.svelte')>>()
  let counts = $state<Partial<Record<string, number>>>({})
  let pieceCount = $state<number>()
  const number = $derived(new Intl.NumberFormat(htmlLang(currentLang())))
  const formatList = $derived(
    new Intl.ListFormat(htmlLang(currentLang()), { type: 'unit', style: 'short' }),
  )
  /** a card's format bubbles (docs/spec/shell.md, Format bubbles); an empty one is left out */
  const bubbles = ({ opensAndSaves, exports }: (typeof homeCategories)[number]) =>
    (
      [
        { id: 'opensAndSaves', label: 'formatsOpenSave', formats: opensAndSaves },
        { id: 'exportsOnly', label: 'formatsExportOnly', formats: exports },
      ] as const
    ).filter((bubble) => bubble.formats.length)
  $effect(() => {
    if (workspace.active !== 'home' || shelf) return
    const load = () => {
      // A direct new-document link still restores the session before activating its tab.
      if (workspace.active !== 'home' || newRoute(readHashRoute(location.hash))?.target) return
      idle = true
      shelf = import('./TemplateShelf.svelte')
      // the catalogue the shelf loads also gives the cards their template counts
      void import('@gladoffice/templates').then(
        ({ templateLibrary }) => (counts = templateCounts(templateLibrary.index)),
      )
      void import('@gladoffice/music-library/files')
        .then(({ LibraryFiles }) => new LibraryFiles().catalog())
        .then((catalog) => (pieceCount = catalog.pieces.length))
        .catch(() => undefined)
    }
    if ('requestIdleCallback' in window) {
      const pending = requestIdleCallback(load, { timeout: 2000 })
      return () => cancelIdleCallback(pending)
    }
    const pending = setTimeout(load, 200)
    return () => clearTimeout(pending)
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
        {@const { id, kind } = category}
        <div
          class="create-slot"
          class:has-card-tools={['slides', 'design', 'web', 'music'].includes(id)}
          class:has-design-tools={id === 'design'}
          class:menu-open={id === 'design' && sizesOpen}
        >
          <button
            class="create-card {id}"
            data-kind={id}
            aria-label={t(`action_${id}`)}
            onclick={() => createNew(category)}
            onpointerenter={() => prefetchEditor(kind, true)}
            onfocus={() => prefetchEditor(kind, true)}
            ><span class="file-icon">{@html fileTile(id)}</span><span class="card-title"
              >{t(`label_${id}`)}</span
            ><span class="card-description">{t(`description_${id}`)}</span>{#if counts[id]}<span
                class="card-templates">{t('templateCount', { n: number.format(counts[id]) })}</span
              >{:else if id === 'music' && pieceCount !== undefined}<span class="card-templates"
                >{t('pieceCount', { n: number.format(pieceCount) })}</span
              >{/if}</button
          >
          {#if id === 'design'}
            <DesignSizes
              bind:open={sizesOpen}
              onCreate={(blank) =>
                createTab('design', undefined, undefined, true, undefined, blank)}
            />
          {/if}
          {#if id === 'slides' || id === 'design' || id === 'web'}
            {@const label = t(
              id === 'slides'
                ? 'presentationTemplates'
                : id === 'web'
                  ? 'websiteTemplates'
                  : 'templateGallery',
            )}
            <button
              class="design-size-button template-library-button {id}"
              aria-label={label}
              title={label}
              onclick={() =>
                (ui.templateLink = {
                  category: id === 'slides' ? 'presentation' : id === 'web' ? 'website' : undefined,
                })}
              ><svg
                class="icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
                ><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 9v12" /></svg
              ></button
            >
          {:else if id === 'music'}
            <!-- the library of ready-made pieces (docs/spec/music-library.md, Shell) -->
            <button
              class="design-size-button music-library-button"
              aria-label={t('musicLibrary')}
              title={t('musicLibrary')}
              onclick={openMusicLibrary}
              ><svg
                class="icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
                ><path d="M4 6h10M4 11h10M4 16h6" /><path d="M19 15.5V5l-3 1" /><circle
                  cx="17"
                  cy="16"
                  r="2"
                /></svg
              ></button
            >
          {/if}
          {#each bubbles(category) as bubble (bubble.id)}
            {@const { shown, more } = bubbleLines(bubble.formats)}
            {@const label = t(bubble.label, { formats: formatList.format(bubble.formats) })}
            <div class="card-formats {id}" data-formats={bubble.id} title={label}>
              {@html icon(bubble.id)}<span class="visually-hidden">{label}</span><span
                class="card-format-lines"
                aria-hidden="true"
                >{#each shown as format (format)}<span>{format}</span>{/each}{#if more}<span
                    class="card-format-more">+{number.format(more)}</span
                  >{/if}</span
              >
            </div>
          {/each}
        </div>
      {/each}
    </div>
  </section>
  <!-- the strip's place is kept while its chunk loads: the recent files below stay put -->
  {#await shelf}
    <div class="templates-placeholder" aria-hidden="true"></div>
  {:then module}
    {#if module}<module.default />{:else}<div
        class="templates-placeholder"
        aria-hidden="true"
      ></div>{/if}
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
        <select
          class="recent-sort"
          aria-label={t('sortRecent')}
          title={t('sortRecent')}
          value={recent.sort}
          onchange={(event) =>
            setRecentSort(event.currentTarget.value === 'name' ? 'name' : 'date')}
        >
          <option value="date">{t('sortByDate')}</option>
          <option value="name">{t('sortByName')}</option>
        </select>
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
            {@const starred = recent.starred.includes(file.id)}
            <li class:is-starred={starred}>
              <button
                class="recent-file {kindOf(file)}"
                onclick={() => openFile(file)}
                onpointerenter={() => prefetchEditor(kindOf(file), true)}
                >{#if thumbs[file.id]}<img
                    class="recent-thumbnail"
                    src={thumbs[file.id]}
                    alt=""
                    draggable="false"
                  />{:else}{@html fileTile(tileOf(file))}{/if}<span class="recent-file-name"
                  >{file.name}</span
                ><span class="recent-file-meta"
                  >{t(`label_${kindOf(file)}`)} · {formatBytes(
                    file.bytes.byteLength,
                    htmlLang(currentLang()),
                  )}</span
                ><span class="recent-file-date">{dates.format(file.lastModified)}</span></button
              >
              <span class="recent-actions">
                <button
                  class="icon-button recent-star"
                  aria-pressed={starred}
                  aria-label={t(starred ? 'unstarFile' : 'starFile', { name: file.name })}
                  title={t(starred ? 'unstarFile' : 'starFile', { name: file.name })}
                  onclick={() => void toggleStar(file)}>{@html starIcon}</button
                >
                {#if !isOpen(file)}
                  <button
                    class="icon-button recent-remove"
                    aria-label={t('removeRecent', { name: file.name })}
                    title={t('removeRecent', { name: file.name })}
                    onclick={() => void forgetRecent(file)}>{@html icon('close')}</button
                  >
                {/if}
              </span>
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
      ><strong>{t('dropTitle')}</strong><span
        >{t('dropText', {
          formats: new Intl.ListFormat(currentLang(), { type: 'conjunction' }).format(dropFormats),
        })}</span
      ></span
    >
    <span class="drop-hint-action quiet-button">{t('browseFiles')}</span>
  </button>
  {#if installHintShown()}
    <div class="install-hint" id="install-hint">
      {@html icon('install')}
      <span class="install-hint-text"
        >{t('installHint')}{#if install.copiesExpire}
          {t('safariKeepsCopies')}{/if}</span
      >
      <button class="quiet-button" id="install-hint-open" onclick={() => (install.open = true)}
        >{t('installHintAction')}</button
      >
      <button
        class="icon-button"
        id="install-hint-dismiss"
        aria-label={t('installHintDismiss')}
        title={t('installHintDismiss')}
        onclick={dismissInstallHint}>{@html icon('close')}</button
      >
    </div>
  {/if}
  <footer class="home-footer">
    <a
      id="home-about-link"
      href={sitePagePath('about', currentLang())}
      target="_blank"
      rel="noopener">{t('aboutGladOffice')}</a
    >
    <a
      id="home-privacy-link"
      href={sitePagePath('privacy', currentLang())}
      target="_blank"
      rel="noopener">{t('privacyLink')}</a
    >
    <a
      id="home-licenses-link"
      href={sitePagePath('licenses', currentLang())}
      target="_blank"
      rel="noopener">{t('licensesLink')}</a
    >
  </footer>
</section>
