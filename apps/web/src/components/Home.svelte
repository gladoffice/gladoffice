<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import { FEATURE_3D, FEATURE_SVG } from '@gladoffice/platform/features'
  import { tick, untrack } from 'svelte'
  import { nextPaint } from '@gladoffice/platform/yield-to-main'
  import {
    readHomeLayout,
    writeHomeLayout,
    type HomeCard,
    type HomeItem,
    type HomeSection,
  } from '../home-layout'
  import HiddenHomeItems from './HiddenHomeItems.svelte'
  import { cardStart, roomColumns } from '../home-rows'
  import SiteFooter from './SiteFooter.svelte'
  import { appSiteLabels, siteFooterLinks } from '../site-footer'
  import HomeSectionTools from './HomeSectionTools.svelte'
  import { moveHomeItem } from '../home-motion'
  import { cardMove, expectCardMove } from '../home-card-move'
  import { htmlLang, platformShortcuts } from '@gladoffice/i18n'
  import type { DesignBlank, RecentFile } from '@gladoffice/platform'
  import {
    homeCategories,
    editorChoiceFor,
    formatBytes,
    recentKind,
    tileKind,
    readHashRoute,
    galleryRoute,
    categoryGalleryRoute,
    templateRoute,
    MUSIC_LIBRARY_ROUTE,
    SCENE_LIST_ROUTE,
  } from '../file-kind'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { fileTile, icon, movingIcon } from '../icons'
  import { newCardRoute, newRoute } from '../new-links'
  import { libraryRoute as overlayRoute } from '../libraries'
  import { openLibrary } from '../lib/libraries.svelte'
  // the image library's picture count, a number the catalogue build writes: the library
  // itself never loads on Home (docs/spec/shell.md, Library count buttons)
  import catalogueCounts from '@gladoffice/templates/counts'
  import { templateCounts } from '../template-counts'
  import { keepPlaces, orderRecent } from '../recent-order'
  import { designThumbnails } from '../thumbnails'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { appSitePath } from '../site-links'
  import {
    clearRecent,
    forgetRecent,
    recent,
    setRecentSort,
    toggleStar,
    workspace,
    openFiles,
    openRecent,
  } from '../lib/workspace.svelte'
  import FormatBubble from './FormatBubble.svelte'
  import type { TabMenuItem } from './TabMenu.svelte'
  import { newLibraryFiles, openMusicLibrary } from '../lib/music-library.svelte'
  import { createNew, createNewFrom, openSceneList } from '../lib/new-link.svelte'
  import { INSTALL_ROUTE } from '../install'
  import { install, installHintShown, openInstall } from '../lib/install.svelte'
  import { openHomePage, ui } from '../lib/ui.svelte'
  import { pageCards } from '../page-cards'

  // the app's Home: the heading paints alone first (docs/spec/shell.md, Home › Heading first)
  let { staged = false }: { staged?: boolean } = $props()
  // decided once, when Home mounts
  const headingFirst = untrack(() => staged)
  let painted = $state(!headingFirst)
  if (headingFirst) void nextPaint().then(() => (painted = true))
  // the room the panel keeps for its scrollbar (scrollbar-gutter), which styles.css takes off
  // the inline-end gutter: the column is as wide as with no scrollbar (shell.md, Heading first)
  let panel = $state<HTMLElement>()
  $effect(() => {
    const at = panel
    if (!at || typeof ResizeObserver === 'undefined') return
    // from the entry's sizes (the panel has no border and no inline padding), never a layout
    // read: WebKit can report before a lazy stylesheet has loaded, and a read then forces the
    // layout it held back, which it reports as a ResizeObserver loop error
    const observer = new ResizeObserver(([entry]) => {
      const room = entry!.borderBoxSize[0]!.inlineSize - entry!.contentBoxSize[0]!.inlineSize
      at.style.setProperty('--home-scrollbar', `${Math.round(room)}px`)
    })
    observer.observe(at)
    return () => observer.disconnect()
  })

  const openShortcut = $derived(platformShortcuts('⌘O', currentLang()))

  let query = $state('')
  // the pointer came onto the list while it builds: until it leaves, no row moves under it
  let held = $state(false)
  let places: string[] = []
  const filtered = $derived.by(() => {
    const ordered = orderRecent(
      recent.files.filter((file) => file.name.toLowerCase().includes(query.trim().toLowerCase())),
      { sort: recent.sort, starred: recent.starred, lang: htmlLang(currentLang()) },
    )
    const files = held ? keepPlaces(ordered, places) : ordered
    places = files.map((file) => file.id)
    return files
  })
  // files an open tab shows, and starred files, stay in the list (docs/spec/shell.md, Recent files)
  const isOpen = (file: RecentFile) => workspace.tabs.some((tab) => tab.file?.id === file.id)
  // only once the list is whole: Clear history promises to forget every file
  const clearable = $derived(
    recent.loaded &&
      recent.files.some((file) => !isOpen(file) && !recent.starred.includes(file.id)),
  )
  const starIcon =
    '<svg class="icon" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>'

  // Design thumbnails, drawn after Home has painted, one at a time (docs/spec/shell.md).
  let thumbs = $state<Record<string, string>>({})
  let idle = $state(false)
  $effect(() => {
    if (!idle || workspace.active !== 'home') return
    const files = recent.files
    const thumbnails = designThumbnails()
    if (recent.loaded) void thumbnails.prune(files.map((file) => file.id))
    for (const file of files.filter((entry) => recentKind(entry).kind === 'design'))
      void thumbnails.get(file).then(({ url, kind }) => {
        if (url && thumbs[file.id] !== url) thumbs[file.id] = url
        if (kind && readKinds[file.id] !== kind) readKinds[file.id] = kind
      })
  })
  const dates = $derived(
    new Intl.DateTimeFormat(htmlLang(currentLang()), { month: 'short', day: 'numeric' }),
  )

  /** the design kinds only a document.json names, once read with the thumbnails */
  const readKinds = $state<Record<string, DesignBlank['kind']>>({})
  // from its record only: a tile never reads the file (opening it does, docs/spec/
  // conversions.md, Unknown files)
  const kindOf = (file: RecentFile) => recentKind(file, readKinds[file.id]).kind ?? 'hex'
  /** a website or app shows Website & App's tile (docs/spec/shell.md, Kind colours) */
  const tileOf = (file: RecentFile) =>
    tileKind(kindOf(file), recentKind(file, readKinds[file.id]).docKind)

  // The template shelf is a separate chunk, fetched once the page is idle.
  let shelf = $state<Promise<typeof import('./TemplateShelf.svelte')>>()
  // Home's Music strip, a chunk of its own as well (docs/spec/shell.md, Home › Music)
  let musicStrip = $state<Promise<typeof import('./HomeMusic.svelte')>>()
  /** the library's files, read once for the piece count and the strip */
  let musicFiles = $state.raw<ReturnType<typeof newLibraryFiles>>()
  let counts = $state<Partial<Record<string, number>>>({})
  let pieceCount = $state<number>()
  const number = $derived(new Intl.NumberFormat(htmlLang(currentLang())))
  /** a card's format bubbles (docs/spec/shell.md, Format bubbles); an empty one is left out */
  // the end bubble shows the exports first, so its start does not repeat the start bubble
  const bubbles = ({ opens, saves, exports }: (typeof homeCategories)[number]) =>
    (
      [
        {
          id: 'opens',
          label: 'formatsOpensLabel',
          lines: [{ key: 'formatsOpensTooltip', formats: opens }],
        },
        {
          id: 'savesAndExports',
          label: 'formatsSavesExportsLabel',
          lines: [
            { key: 'formatsExportTooltip', formats: exports },
            { key: 'formatsSavesTooltip', formats: saves },
          ],
        },
      ] as const
    )
      .map((bubble) => ({
        ...bubble,
        lines: bubble.lines.filter((line) => line.formats.length),
        // each once: an alsoSaved export (the SVG card's .svg) is in Exports and Saves
        formats: [...new Set(bubble.lines.flatMap((line) => line.formats))],
      }))
      .filter((bubble) => bubble.formats.length)
  $effect(() => {
    if (workspace.active !== 'home' || shelf) return
    const load = () => {
      // A direct new-document link still restores the session before activating its tab.
      if (workspace.active !== 'home' || newRoute(readHashRoute(location.hash))?.target) return
      idle = true
      shelf = import('./TemplateShelf.svelte')
      musicStrip = import('./HomeMusic.svelte')
      // the catalogue the shelf loads also gives the cards their template counts
      void import('@gladoffice/templates').then(
        ({ templateLibrary }) => (counts = { ...counts, ...templateCounts(templateLibrary.index) }),
      )
      // the SVG Vector card's: its SVG assets (svg-editor.md, SVG assets); none with SVG off
      if (FEATURE_SVG)
        void import('@gladoffice/svg/samples')
          .then(({ SVG_ASSET_COUNT }) => (counts = { ...counts, svg: SVG_ASSET_COUNT }))
          .catch(() => undefined)
      // the 3D card's: the sample scenes (scene3d.md, New from template); none with 3D off
      if (FEATURE_3D)
        void import('@gladoffice/model-library/scenes')
          .then(({ loadScenes }) => loadScenes())
          .then(({ scenes }) => (counts = { ...counts, scene3d: scenes.length }))
          .catch(() => undefined)
      // the Audio card's: the built-in sound effects (audio.md, Sound effects); the id list
      // is a few KiB with no signal code, so the synthesizer stays out of Home
      void import('@gladoffice/music-core/sfx-ids')
        .then(({ SFX_IDS }) => (counts = { ...counts, audio: SFX_IDS.length }))
        .catch(() => undefined)
      musicFiles = newLibraryFiles()
      void musicFiles
        .then((files) => files.catalog())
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

  let layout = $state(readHomeLayout())
  // Settings › Home: Restore default Home layout, and its Undo, replace the stored layout
  $effect(() => {
    if (ui.homeLayout) layout = readHomeLayout()
  })
  // a website opened or published since brings its card when Home is shown again, one from another
  // browser tab at once (shell.md, Website content card)
  let elsewhere = $state(0)
  const pages = $derived.by(() => {
    void [workspace.active, ui.page, elsewhere]
    return pageCards()
  })
  let pageCount = untrack(() => pages.length)
  $effect.pre(() => {
    if (pages.length === pageCount) return
    pageCount = pages.length
    layout = readHomeLayout()
  })
  const visibleCards = $derived(layout.cards.filter((id) => !layout.hidden.includes(id)))
  /** each card with its editor's category, or its page (shell.md, Batch convert page) */
  const cards = $derived(
    visibleCards.map((id) => ({
      id,
      category: homeCategories.find((card) => card.id === id),
      page: pages.find((card) => card.id === id),
    })),
  )
  const shown = (id: HomeItem) => !layout.hidden.includes(id)
  const itemName = (id: HomeItem) =>
    t(
      id === 'recent'
        ? 'recentFiles'
        : id === 'templates'
          ? 'templates'
          : id === 'music'
            ? 'homeMusic'
            : id === 'install'
              ? 'installTitle'
              : `label_${id}`,
    )
  const hiddenItems = $derived(
    layout.hidden
      .filter((id) => id !== 'install' || installHintShown())
      .map((id) => ({
        id,
        label: itemName(id),
        // Recent files has nothing to open; Templates and Music open their libraries
        open: id !== 'recent',
        href:
          id === 'templates'
            ? galleryRoute()
            : id === 'music'
              ? MUSIC_LIBRARY_ROUTE
              : pages.find((card) => card.id === id)?.href,
      })),
  )

  const isSection = (id: HomeItem): id is HomeSection => layout.sections.includes(id as HomeSection)
  /** the element that shows a Home item, for its hide and restore motion */
  const itemElement = (id: HomeItem) =>
    id === 'install'
      ? document.querySelector('#install-hint')
      : isSection(id)
        ? document.querySelector(`[data-home-section="${id}"]`)
        : document.querySelector(`.create-card.${id}`)?.closest('.create-slot')
  function hideItem(id: HomeItem, keyboard = false): void {
    expectCardMove()
    void moveHomeItem(
      'hide',
      () => itemElement(id),
      async () => {
        if (!layout.hidden.includes(id)) layout.hidden.push(id)
        writeHomeLayout(layout)
        await tick()
      },
    ).then(() => {
      if (keyboard) document.querySelector<HTMLButtonElement>('.hidden-items-trigger')?.focus()
    })
  }
  function restoreItem(id: HomeItem): void {
    expectCardMove()
    let last = false
    void moveHomeItem(
      'restore',
      () => itemElement(id),
      async () => {
        layout.hidden = layout.hidden.filter((item) => item !== id)
        writeHomeLayout(layout)
        last = !hiddenItems.length
        await tick()
      },
    ).then(() => {
      if (last) focusItem(id)
    })
  }
  /** Restore all: every listed item at once; focus goes to the first, as the pill goes */
  function restoreAll(): void {
    const ids = hiddenItems.map((item) => item.id)
    expectCardMove()
    void moveHomeItem(
      'restore',
      () => null,
      async () => {
        layout.hidden = layout.hidden.filter((item) => !ids.includes(item))
        writeHomeLayout(layout)
        await tick()
      },
    ).then(() => {
      if (ids[0]) focusItem(ids[0])
    })
  }
  function focusItem(id: HomeItem): void {
    const target =
      id === 'install'
        ? '#install-hint-open'
        : isSection(id)
          ? `[data-home-section="${id}"] button`
          : `.create-card.${id}`
    document.querySelector<HTMLElement>(target)?.focus({ preventScroll: true })
  }
  function openHidden(id: HomeItem): void {
    // Music and Templates open their libraries (the Music card shares the section's id)
    if (id === 'music') return openMusicLibrary()
    if (id === 'templates') ui.templateLink = templateRoute(readHashRoute(galleryRoute()))
    else if (id === 'install') openInstall()
    else {
      const page = pages.find((card) => card.id === id)
      if (page) return openHomePage(page.id)
      const card = homeCategories.find((category) => category.id === id)
      if (card) void createNew(card)
    }
  }
  function moveSection(id: HomeSection, direction: -1 | 1): void {
    const index = layout.sections.indexOf(id)
    const next = index + direction
    if (next < 0 || next >= layout.sections.length) return
    const button = document.querySelector<HTMLButtonElement>('.home-section-tools :focus-visible')
    layout.sections[index] = layout.sections[next]!
    layout.sections[next] = id
    writeHomeLayout(layout)
    // the move takes the section out of the page, and the button is off at either end
    void tick().then(() =>
      (button?.disabled
        ? button.parentElement!.querySelector<HTMLButtonElement>(':scope > :enabled')
        : button
      )?.focus(),
    )
  }
  // the site footer (docs/spec/shell.md, Site footer): pages in the interface language, each
  // in a new tab so open documents stay
  const footerLinks = () =>
    siteFooterLinks({
      labels: appSiteLabels(t),
      link: (target) => ({ href: appSitePath(target, currentLang()) }),
      newTab: true,
    })
  /** the footer's logo is Home's own: a plain click goes back to the top */
  function footerHome(event: MouseEvent): void {
    event.preventDefault()
    ;(event.currentTarget as HTMLElement).closest('#home-panel')?.scrollTo({ top: 0 })
  }
  /** a link's plain click stays in the app; a modified one is the browser's (a new tab) */
  function follow(event: MouseEvent, action: () => void): void {
    if (!plainClick(event)) return
    event.preventDefault()
    action()
  }
  // Files dragged over the PDF card make a new PDF from them (docs/spec/shell.md, Home ›
  // PDF card drop); the drop overlay lets the drag through to a `data-file-drop` zone.
  let dropDepth = $state(0)
  const isFileDrag = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')
  const dropZone = {
    ondragenter(event: DragEvent) {
      if (!isFileDrag(event)) return
      event.preventDefault()
      dropDepth += 1
    },
    ondragover(event: DragEvent) {
      if (!isFileDrag(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    },
    ondragleave() {
      dropDepth = Math.max(0, dropDepth - 1)
    },
    ondrop(event: DragEvent) {
      if (!isFileDrag(event)) return
      // handled here: the window's drop handler leaves it alone
      event.preventDefault()
      dropDepth = 0
      const category = homeCategories.find((entry) => entry.id === 'pdf')
      const files = [...(event.dataTransfer?.files ?? [])]
      if (category && files.length) void createNewFrom(category, files)
    },
  }
  // Open with on a recent file whose format more than one editor opens (docs/spec/shell.md,
  // New and Open with): the tab menu's look, at the pointer or under the focused file
  let recentMenu = $state<{ file: RecentFile; at: { x: number; y: number }; from: HTMLElement }>()
  function openRecentMenu(file: RecentFile, from: HTMLElement, at?: { x: number; y: number }) {
    if (!at) {
      const rect = from.getBoundingClientRect()
      at = { x: document.dir === 'rtl' ? rect.right : rect.left, y: rect.bottom + 4 }
    }
    recentMenu = { file, at, from }
  }
  function recentMenuItems(file: RecentFile): TabMenuItem[] {
    return (editorChoiceFor(file.name)?.editors ?? []).map((kind) => ({
      label: t('openWithEditor', { editor: t(`label_${kind}`) }),
      run: () => void openRecent(file, kind),
    }))
  }

  /**
   * the gallery a card's template count leads to; the 3D card's, its sample scene list; the
   * SVG Vector card's, its SVG assets
   */
  const libraryRoute = (id: HomeCard) =>
    id === 'scene3d' ? SCENE_LIST_ROUTE : (categoryGalleryRoute(id) ?? galleryRoute())

  async function moveCard(id: HomeCard, direction: -1 | 1): Promise<void> {
    const other = visibleCards[visibleCards.indexOf(id) + direction]
    const index = layout.cards.indexOf(id)
    const next = layout.cards.indexOf(other)
    expectCardMove(id, other)
    layout.cards[index] = other
    layout.cards[next] = id
    writeHomeLayout(layout)
    await tick()
    const slot = document.querySelector(`.create-card.${id}`)!.closest('.create-slot')!
    const control = direction === -1 ? '.card-move-left' : '.card-move-right'
    const button =
      slot.querySelector<HTMLButtonElement>(control) ??
      slot.querySelector<HTMLButtonElement>('.card-move-left, .card-move-right')!
    button.focus()
  }
</script>

<svelte:window onstorage={() => (elsewhere += 1)} />

{#snippet sectionTools(id: HomeSection)}
  <HomeSectionTools
    name={itemName(id)}
    first={layout.sections[0] === id}
    last={layout.sections.at(-1) === id}
    onMove={(direction) => moveSection(id, direction)}
    onHide={(keyboard) => hideItem(id, keyboard)}
  />
{/snippet}
{#snippet templateTools()}{@render sectionTools('templates')}{/snippet}
{#snippet musicTools()}{@render sectionTools('music')}{/snippet}

<section
  id="home-panel"
  bind:this={panel}
  aria-label={t('home')}
  class="home-panel"
  class:no-card-descriptions={!ui.homeDescriptions}
  hidden={workspace.active !== 'home' || !!ui.page}
>
  <!-- Settings › Home can hide it; the top bar then shows its Open button (shell.md) -->
  {#if ui.homeHeading}<div class="home-heading">
      <div>
        <h1>{t('slogan')}</h1>
        <p class="subtitle">{t('sloganNote')}</p>
      </div>
      <button class="primary-button home-open" data-opens-document onclick={() => openFiles()}
        ><svg
          class="icon"
          data-icon="open"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
          ><path d="M3 19V5a2 2 0 0 1 2-2h4l3 3h4a2 2 0 0 1 2 2v2" /><path
            class="folder-front"
            d="M3 19V8h15v11H3Z"
          /></svg
        >{t('openOrDropFile')}<span class="keyboard-hint" aria-hidden="true">{openShortcut}</span
        ></button
      >
    </div>{/if}
  {#if painted}{@render belowHeading()}{/if}
  {#if recentMenu}
    {#await import('./TabMenu.svelte') then context}
      <context.default
        label={recentMenu.file.name}
        items={recentMenuItems(recentMenu.file)}
        at={recentMenu.at}
        onClose={(refocus) => {
          const from = recentMenu?.from
          recentMenu = undefined
          if (refocus) from?.focus()
        }}
      />
    {/await}
  {/if}
</section>

{#snippet belowHeading()}
  <section class="create-section" aria-label={t('startNew')}>
    {#if hiddenItems.length}
      <div class="home-layout-bar">
        <HiddenHomeItems
          items={hiddenItems}
          onOpen={openHidden}
          onRestore={restoreItem}
          onRestoreAll={restoreAll}
        />
      </div>
    {/if}
    <div class="create-grid" style={roomColumns(cards.length)}>
      {#each cards as { id, category, page }, index (id)}
        <div class="create-slot" style={cardStart(cards.length, index)} animate:cardMove>
          <div class="create-surface">
            <!-- named by the title it shows (speech input says what it sees, WCAG 2.5.3); its
              description is drawn beside the link, over the room the link keeps for it, so its
              text is no part of the link (axe and speech input read a link's text, hidden or
              not) and only describes it -->
            <a
              class="create-card {id}"
              class:drop-target={id === 'pdf' && dropDepth > 0}
              href={category ? newCardRoute(category.id) : page?.href}
              data-kind={id}
              data-command="home.new.{id}"
              data-opens-document={category ? '' : undefined}
              data-file-drop={id === 'pdf' ? '' : undefined}
              {...id === 'pdf' ? dropZone : {}}
              aria-label={category
                ? t('createCardName', {
                    name: t(`label_${id}`),
                    action: t(`action_${category.id}`),
                  })
                : undefined}
              aria-describedby="create-card-description-{id}"
              onclick={(event) =>
                follow(event, () =>
                  category ? createNew(category) : page && openHomePage(page.id),
                )}
              ><span class="card-heading"
                ><span class="file-icon">{@html trustedHtml(fileTile(id))}</span><span
                  class="card-title">{t(`label_${id}`)}</span
                ></span
              ><span class="card-description-room" title={t(`description_${id}`)}></span></a
            ><span class="card-description" id="create-card-description-{id}"
              >{t(`description_${id}`)}</span
            >
            {#if id === 'slides' || id === 'design' || id === 'web' || id === 'movie' || (id === 'scene3d' && counts.scene3d)}
              <a
                class="card-templates {id}"
                href={libraryRoute(id)}
                title={t('openTemplateLibrary')}
                aria-label={counts[id] !== undefined
                  ? t('seeEditorTemplates', {
                      count: t('templateCount', { n: number.format(counts[id]) }),
                      kind: t(`label_${id}`),
                    })
                  : undefined}
                onclick={(event) =>
                  follow(event, () =>
                    id === 'scene3d'
                      ? openSceneList()
                      : (ui.templateLink = templateRoute(readHashRoute(libraryRoute(id)))),
                  )}
                >{counts[id] !== undefined
                  ? t('templateCount', { n: number.format(counts[id]) })
                  : t('templateGallery')}</a
              >
            {:else if id === 'svg'}
              <!-- the libraries' counts link to their addresses (docs/spec/libraries.md, 2) -->
              <a
                class="card-templates svg"
                href={overlayRoute('svg-assets')}
                title={t('openSvgAssets')}
                onclick={(event) => follow(event, () => openLibrary('svg-assets'))}
                >{counts.svg
                  ? t('assetCount', { n: number.format(counts.svg) })
                  : t('svgAssets')}</a
              >
            {:else if id === 'image'}
              <a
                class="card-templates image"
                href={overlayRoute('pictures')}
                title={t('openImageLibrary')}
                onclick={(event) => follow(event, () => openLibrary('pictures'))}
                >{t('imageCount', { n: number.format(catalogueCounts.pictures) })}</a
              >
            {:else if id === 'audio'}
              <a
                class="card-templates audio"
                href={overlayRoute('sounds')}
                title={t('openSoundEffects')}
                onclick={(event) => follow(event, () => openLibrary('sounds'))}
                >{counts.audio
                  ? t('soundEffectCount', { n: number.format(counts.audio) })
                  : t('librarySounds')}</a
              >
            {:else if id === 'music'}
              <a
                class="card-templates music"
                href={MUSIC_LIBRARY_ROUTE}
                title={t('openMusicLibrary')}
                onclick={(event) => follow(event, () => openMusicLibrary())}
                >{pieceCount !== undefined
                  ? t('pieceCount', { n: number.format(pieceCount) })
                  : t('musicLibrary')}</a
              >
            {/if}
            {#each category ? bubbles(category) : [] as bubble (bubble.id)}
              <FormatBubble
                category={id}
                type={bubble.id}
                formats={bubble.formats}
                lines={bubble.lines.map((line) => ({
                  text: t(line.key, { formats: line.formats.join(' ') }),
                  formats: line.formats.join(' '),
                }))}
                actionLabel={t(bubble.label, {
                  action: t(`action_${category!.id}`),
                  formats: bubble.formats.join(' '),
                })}
                onAction={() => createNew(category!)}
                active={workspace.active === 'home'}
              />
            {/each}
            <div class="card-actions">
              <button
                class="icon-button card-hide"
                aria-label={t('hideHomeItem', { name: t(`label_${id}`) })}
                title={t('hideHomeItem', { name: t(`label_${id}`) })}
                onclick={(event) => hideItem(id, event.detail === 0)}
                >{@html trustedHtml(movingIcon('close'))}</button
              >
              {#if index > 0}
                <button
                  class="icon-button card-move-left"
                  aria-label={t('moveHomeCardLeft', { name: t(`label_${id}`) })}
                  title={t('moveHomeCardLeft', { name: t(`label_${id}`) })}
                  onclick={() => moveCard(id, -1)}
                  >{@html trustedHtml(movingIcon('arrowLeft', 'directional-icon'))}</button
                >
              {/if}
              {#if index < cards.length - 1}
                <button
                  class="icon-button card-move-right"
                  aria-label={t('moveHomeCardRight', { name: t(`label_${id}`) })}
                  title={t('moveHomeCardRight', { name: t(`label_${id}`) })}
                  onclick={() => moveCard(id, 1)}
                  >{@html trustedHtml(movingIcon('arrowRight', 'directional-icon'))}</button
                >
              {/if}
            </div>
          </div>
        </div>
      {/each}
    </div>
  </section>
  {#each layout.sections as section (section)}
    {#if section === 'templates'}
      {#await shelf}
        <div
          class="templates-placeholder"
          data-home-section="templates"
          hidden={!shown('templates')}
          aria-hidden="true"
        ></div>
      {:then module}
        {#if module}<module.default
            visible={shown('templates')}
            sectionTools={templateTools}
          />{:else}<div
            class="templates-placeholder"
            data-home-section="templates"
            hidden={!shown('templates')}
            aria-hidden="true"
          ></div>{/if}
      {/await}
    {:else if section === 'music'}
      {#await musicStrip}
        <div
          class="music-placeholder"
          data-home-section="music"
          hidden={!shown('music')}
          aria-hidden="true"
        ></div>
      {:then module}
        {#if module}<module.default
            visible={shown('music')}
            sectionTools={musicTools}
            files={musicFiles}
          />{:else}<div
            class="music-placeholder"
            data-home-section="music"
            hidden={!shown('music')}
            aria-hidden="true"
          ></div>{/if}
      {/await}
    {:else}
      <section
        class="recent-section"
        data-home-section="recent"
        hidden={!shown('recent')}
        aria-labelledby="recent-heading"
      >
        <div class="section-heading">
          <div class="home-section-title">
            <h2 id="recent-heading">
              {t('recentFiles')}
              <span id="recent-count" class="count">{recent.files.length || ''}</span>
            </h2>
            {@render sectionTools('recent')}
          </div>
          <div class="recent-tools">
            <label class="search-field"
              ><input
                id="recent-search"
                type="search"
                placeholder={t('findRecent')}
                aria-label={t('findRecent')}
                bind:value={query}
              />{@html trustedHtml(movingIcon('search'))}</label
            >
            <LazySelect
              class="recent-sort"
              aria-label={t('sortRecent')}
              title={t('sortRecent')}
              value={recent.sort}
              options={[
                { value: 'date', label: t('sortByDate') },
                { value: 'name', label: t('sortByName') },
              ]}
              onchange={(event) =>
                setRecentSort(event.currentTarget.value === 'name' ? 'name' : 'date')}
            />
            {#if clearable}
              <button class="quiet-button" onclick={() => void clearRecent()}
                >{t('clearHistory')}</button
              >
            {/if}
          </div>
        </div>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          id="recent-list"
          aria-live={recent.loaded ? 'polite' : 'off'}
          onpointerenter={() => (held = !recent.loaded)}
          onpointerleave={() => (held = false)}
        >
          {#if !recent.loaded && !filtered.length}
            <p class="loading-recents">{t('loadingFiles')}</p>
          {:else if recent.unavailable}
            {t('recentUnavailable')}
          {:else if !recent.files.length}
            <p class="empty-recents">{t('recentEmpty')}</p>
          {:else if !filtered.length}
            <div class="no-recent-matches">
              {@html trustedHtml(icon('search'))}<strong>{t('noMatches')}</strong><span
                >{t('tryAnotherName')}</span
              >
            </div>
          {:else}
            <ul class="recent-files">
              {#each filtered as file (file.id)}
                {@const starred = recent.starred.includes(file.id)}
                <li class:is-starred={starred}>
                  <button
                    class="recent-file {kindOf(file)}"
                    data-opens-document
                    onclick={() => openRecent(file)}
                    oncontextmenu={(event) => {
                      if (!editorChoiceFor(file.name)) return
                      event.preventDefault()
                      // the context menu key already opened it under the file
                      if (recentMenu?.file.id !== file.id)
                        openRecentMenu(file, event.currentTarget, {
                          x: event.clientX,
                          y: event.clientY,
                        })
                    }}
                    onkeydown={(event) => {
                      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))
                        return
                      if (!editorChoiceFor(file.name)) return
                      event.preventDefault()
                      openRecentMenu(file, event.currentTarget)
                    }}
                    >{#if thumbs[file.id]}<img
                        class="recent-thumbnail"
                        src={thumbs[file.id]}
                        alt=""
                        draggable="false"
                      />{:else}{@html trustedHtml(fileTile(tileOf(file)))}{/if}<span
                      class="recent-file-name"><bdi>{file.name}</bdi></span
                    ><span class="recent-file-meta"
                      >{t(`label_${kindOf(file)}`)} · {formatBytes(
                        file.size,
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
                      onclick={() => void toggleStar(file)}>{@html trustedHtml(starIcon)}</button
                    >
                    {#if !isOpen(file)}
                      <button
                        class="icon-button recent-remove"
                        aria-label={t('removeRecent', { name: file.name })}
                        title={t('removeRecent', { name: file.name })}
                        onclick={() => void forgetRecent(file)}
                        >{@html trustedHtml(movingIcon('close'))}</button
                      >
                    {/if}
                  </span>
                </li>
              {/each}
            </ul>
            {#if !recent.loaded}<p class="loading-recents">{t('loadingFiles')}</p>{/if}
          {/if}
        </div>
      </section>
    {/if}
  {/each}
  {#if installHintShown() && shown('install')}
    <div class="install-hint" id="install-hint">
      {@html trustedHtml(icon('install'))}
      <span class="install-hint-text"
        >{t('installHint')}{#if install.copiesExpire}{` ${t('safariKeepsCopies')}`}{/if}</span
      >
      <a
        class="quiet-button"
        id="install-hint-open"
        href={INSTALL_ROUTE}
        onclick={(event) => follow(event, openInstall)}>{t('installHintAction')}</a
      >
      <button
        class="icon-button"
        id="install-hint-dismiss"
        aria-label={t('installHintDismiss')}
        title={t('installHintDismiss')}
        onclick={(event) => hideItem('install', event.detail === 0)}
        >{@html trustedHtml(movingIcon('close'))}</button
      >
    </div>
  {/if}
  <SiteFooter
    home={{ label: t('brandHome'), href: './', current: true }}
    links={footerLinks()}
    newTabHint={t('opensInNewTab')}
    onHome={footerHome}
  />
{/snippet}
