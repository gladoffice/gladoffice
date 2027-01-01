<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  import { registerArtboardCapabilities } from '@gladoffice/artboard/capabilities'

  // the gallery's pages draw their charts through the one capability the shelf reaches
  // (docs/spec/architecture.md, Artboard capabilities)
  registerArtboardCapabilities({ pptxChart: () => import('@gladoffice/pptx-artboard/chart') })
</script>

<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { showModalWhen } from '@gladoffice/ui/show-modal'
  // Loaded after first paint: the template catalogue and gallery never weigh on
  // the shell's initial bundle.
  import type { Snippet } from 'svelte'
  import { untrack } from 'svelte'
  import '@gladoffice/artboard/styles.css'
  import '@gladoffice/ui/gallery-dialog.css'
  import {
    GALLERY_DEFAULTS,
    TemplateStrip,
    decodeGalleryFilters,
    encodeGalleryFilters,
    galleryHref,
    pickOnePerCategory,
    setLang,
    setTheme,
    templateHref,
    type GalleryFilters,
    type TemplateMeta,
  } from '@gladoffice/artboard/gallery/home'
  import { cardPage, templateLibrary, CATALOGUE_COUNTS } from '@gladoffice/templates'
  import {
    FEATURED,
    SHELF_CANDIDATES,
    SHELF_CATEGORIES as shelfCategories,
    SHELF_POOL,
    withShelfVideo,
  } from '@gladoffice/templates/shelf'
  import type { StylePickerService } from '@gladoffice/artboard/style-picker'
  import { catalogCategories, categoryScope } from '@gladoffice/artboard/template-search'
  import { readHashRoute, templateRoute } from '../file-kind'
  import { stylePickerService } from '../style-service'
  import { fileTile, movingIcon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { notify } from '../lib/notices.svelte'
  import { theme } from '../lib/theme.svelte'
  import { ui } from '../lib/ui.svelte'
  import { activate, createTemplateTab, findTab } from '../lib/workspace.svelte'
  import { historyBack, historyPush, historyReplace, historyStep } from '../lib/history-queue'
  import {
    galleryEntries,
    hiddenCategory,
    homeChips,
    shownLibrary,
    templateEditor,
  } from '../template-counts'
  import { splitOrigin, withOrigin, type LibraryOrigin } from '../libraries'

  let { visible = true, sectionTools }: { visible?: boolean; sectionTools?: Snippet } = $props()

  // with Video off no category that opens as a video (Feature switches); the SVG assets are
  // not templates (svg-editor.md, SVG assets)
  const shown = shownLibrary(templateLibrary)
  // every category under the editor that opens it, each top-level entry with that editor's
  // Home tile; a parent named like its Home card (docs/spec/shell.md, Category groups)
  const galleryLibrary = {
    ...shown,
    categoryGroups: galleryEntries(catalogCategories(shown)).map(({ id, editor, categories }) => ({
      id,
      categories,
      icon: fileTile(editor),
      ...(categories.length === 1 && categories[0] === id
        ? {}
        : { name: () => t(`label_${editor}`) }),
    })),
  }
  const stripLibrary = { ...galleryLibrary, cardPage }
  const categories = shelfCategories.filter((category) => !hiddenCategory(category))

  // One template from each of the featured categories, one scrolling row, taking turns
  // by the local date (docs/spec/shell.md, Home › Templates › Home strip); the same
  // categories are chips, ordered by catalogue counts, with Video after Mobile App; the fixed
  // video example follows the mobile app card. The date is the day Home loaded.
  const today = new Date()
  const curated = Object.values(FEATURED).flat()
  const chips = homeChips(catalogCategories({ index: shown.index, categories }))
  const candidates = SHELF_CANDIDATES.filter(({ category }) => !hiddenCategory(category))
  const items = $derived(
    withShelfVideo(
      pickOnePerCategory(candidates, {
        categories,
        locale: currentLang(),
        curated,
        pool: SHELF_POOL,
        date: today,
      }),
      candidates,
    ),
  )
  // Browsing and full-page previews load when asked for; the strip starts with cards only.
  let dialogs = $state<Promise<typeof import('@gladoffice/artboard/gallery')>>()
  const loadDialogs = () => (dialogs ??= import('@gladoffice/artboard/gallery'))
  $effect(() => {
    if (galleryOpen || linked) loadDialogs()
  })
  let dialog = $state<HTMLDialogElement>()
  let galleryOpen = $state(false)
  /** the gallery's filters, which its address shows (docs/spec/shell.md, Gallery addresses) */
  let galleryFilters = $state.raw<GalleryFilters>(GALLERY_DEFAULTS)
  /**
   * the tab whose editor opened the gallery (`from`, or `insert` from its Templates panel;
   * docs/spec/libraries.md, 1), which its address keeps and a chosen template follows
   * (libraries.md, 3 and 5)
   */
  let origin = $state.raw<LibraryOrigin>({})
  /** the gallery's address: its filters, then where it was opened */
  const galleryAddress = () => withOrigin(galleryHref(galleryFilters), origin)
  let search = $state('')
  /**
   * the template whose preview is open: chosen on a card or named by a link
   * (docs/spec/shell.md, Home › Templates › Cards and Links)
   */
  let linked = $state<TemplateMeta>()
  /** the gallery's Style filter (docs/spec/shell.md, Home › Templates › Gallery filters) */
  let stylePicker = $state.raw<StylePickerService>()
  void stylePickerService().then((service) => (stylePicker = service))

  // Keep Home's reserved space until the strip can render in the shell's language.
  const language = $derived(setLang(currentLang()))
  $effect(() => setTheme(theme.effective))
  // a preview's Style row names its styles from a small file per language: fetch it as Home
  // shows, so the names are there when a preview opens (shell.md, Preview facts)
  $effect(() => {
    const lang = currentLang()
    void stylePicker?.styleNames(lang).catch(() => undefined)
  })

  // A template link: its preview, the gallery, or a notice when it names nothing.
  $effect(() => {
    const link = ui.templateLink
    if (!link) return
    untrack(() => {
      ui.templateLink = undefined
      // a tab that is not open (a reload, a shared link) is dropped
      const own = splitOrigin(link.params ?? '', (id) => !!findTab(id))
      origin = own.origin
      if (!link.id) {
        const filters = knownFilters(own.params)
        // Back from a preview over the gallery: the same filters keep the gallery's place
        if (!galleryOpen) seeAll(filters)
        else if (encodeGalleryFilters(filters) !== encodeGalleryFilters(galleryFilters))
          galleryFilters = filters
        return
      }
      const summary = galleryLibrary.index.find((meta) => meta.id === link.id)
      if (!summary) {
        notify(() => t('templateNotFound'), true)
        leaveLink()
      } else {
        // through loadCatalog, so the card gets its name in the reader's language too
        void loadDialogs()
          .then(({ loadCatalog }) => loadCatalog(galleryLibrary, [summary.category]))
          .then((metas) => {
            if (templateRoute(readHashRoute(location.hash))?.id !== link.id) return
            linked = metas.find((meta) => meta.id === link.id)
            templateOpenings += 1
          })
          .catch((error) =>
            notify(
              () =>
                `${t('openNamedFailed', { name: link.id!, error: String(error) })} ${t('tryAgain')}`,
              true,
            ),
          )
      }
    })
  })

  /** The address bar stops naming a template once its preview or the gallery closes. */
  function leaveLink(): void {
    if (!templateRoute(readHashRoute(location.hash))) return
    // the gallery added this entry (its depth says so, after a Back and Forward too): Back
    // returns to where it was opened
    if (templateDepth() > 0) void historyBack()
    else historyReplace('#/home', null)
  }
  /**
   * How many entries the gallery and its preview pushed up to the current one: each records
   * its depth in its own history state, so Back and Forward between them keep it right
   */
  const templateDepth = (): number =>
    (history.state as { templateDepth?: number } | null)?.templateDepth ?? 0

  /** an address's filters; an unknown category is the Template library */
  function knownFilters(params = ''): GalleryFilters {
    const filters = decodeGalleryFilters(params)
    const { category } = filters
    const categories = category ? categoryScope(galleryLibrary, category) : []
    if (category && !galleryLibrary.index.some((meta) => categories.includes(meta.category)))
      delete filters.category
    return filters
  }

  // The gallery's address follows its filters, so it can be shared or reloaded.
  $effect(() => {
    if (!galleryOpen) return
    const address = galleryAddress()
    untrack(() => {
      if (location.hash === address) return
      if (templateRoute(readHashRoute(location.hash))) historyReplace(address)
      else {
        // its depth from the entry it is pushed over, once a pending Back has landed
        historyPush(address, () => ({ templateDepth: templateDepth() + 1 }))
      }
    })
  })

  /**
   * Each time the user leaves the gallery or a preview (Close, Back, an edited address), a
   * template choice still loading is void (its ticket; libraries.md, 3). Once a choice closes
   * them itself, the leaves its own closing causes (events that come later) void nothing.
   */
  let templateSession = 0
  const left = () => {
    templateSession += 1
    // what a preview without the gallery was opened for ends with it
    if (!galleryOpen) origin = {}
  }
  /** each opening of the gallery or a preview: a choice holds only until the next one (review r6) */
  let templateOpenings = 0

  /** Back, Forward or an edited address that leaves a preview or the gallery closes it. */
  function hashChanged(): void {
    const link = templateRoute(readHashRoute(location.hash))
    if (linked && link?.id !== linked.id) {
      linked = undefined
      left()
    }
    if (dialog?.open && !link) {
      dialog.close()
      left()
    }
  }

  /**
   * Whether the preview's address is in an entry its opening pushed: such an entry records
   * its depth (Back and Forward onto it included); a link's own entry records none.
   */
  const ownPreviewEntry = () =>
    !!templateRoute(readHashRoute(location.hash))?.id && templateDepth() > 0

  /** A card was chosen: its preview, at the template's own address. */
  function showPreview(meta: TemplateMeta): void {
    // Keep the current preview while the user acts on it.
    if (linked) return
    // its depth from the entry it is pushed over, once a pending Back has landed
    historyPush(withOrigin(templateHref(meta.id), origin), () => ({
      templateDepth: templateDepth() + 1,
    }))
    linked = meta
    templateOpenings += 1
  }
  /** The preview closes: back to the address it was opened from, decided where history is. */
  function closePreview(): void {
    linked = undefined
    left()
    void historyStep(() => {
      if (!templateRoute(readHashRoute(location.hash))?.id) return
      if (ownPreviewEntry()) void historyBack()
      else if (galleryOpen) historyReplace(galleryAddress())
      else leaveLink()
    })
  }
  /**
   * Use this template. History ends [..., where the preview was opened, the design]:
   * a preview a card opened gives its own entry to the design's tab; a preview a link
   * opened leaves Home's or the gallery's address under the design's. Back from the
   * design never reopens the preview, and no Back is a step that changes nothing.
   */
  async function open(meta: TemplateMeta, lang: string): Promise<void> {
    let ownEntry = false
    const { project } = origin
    // the choice's ticket: void once the user leaves the gallery or the preview (3)
    const session = templateSession
    const openings = templateOpenings
    /** set when the choice closes the gallery and preview itself: from then on it holds */
    let closing = false
    const ticket = () => templateOpenings === openings && (closing || templateSession === session)
    /** `insertedInto`: the template went to that tab's editor, whose address takes the preview's */
    const close = (insertedInto?: string): Promise<void> | void => {
      // `insertedInto` is the empty tab the template replaces (New file from it): back over
      // the gallery's and the preview's entries onto that tab's, which the template's tab
      // then takes (libraries.md, 3): Back never reopens the gallery or the closed tab
      if (insertedInto && !origin.insert) return closeOnto(insertedInto)
      closing = ticket()
      const named = !!templateRoute(readHashRoute(location.hash))?.id
      ownEntry = named && ownPreviewEntry()
      if (named && !ownEntry) historyReplace(galleryOpen ? galleryAddress() : '#/home', null)
      else if (ownEntry && insertedInto) historyReplace(`#/${insertedInto}`, null)
      dialog?.close()
      linked = undefined
    }
    const closeOnto = async (tabId: string) => {
      closing = ticket()
      ownEntry = false
      linked = undefined
      // the entries the gallery and the preview pushed, as the current entry records them
      // (once every pending traversal has landed): Back and Forward between them included
      let steps = 0
      await historyStep(() => (steps = templateDepth()))
      // a card chosen while that step waited (a newer opening): this choice touches nothing
      if (!ticket()) return
      if (steps) await historyBack(steps)
      else {
        // opened by its address: no entry of its own, the empty tab's address takes it
        historyReplace(`#/${tabId}`, null)
        activate(tabId, false)
      }
      // landed off the gallery's address: closing it no longer touches the history, unless a
      // newer opening came meanwhile (review r7)
      if (ticket() && dialog?.open) dialog.close()
    }
    // `show` false: unshown, to take an empty tab's place and entry (libraries.md, 3)
    const make = (show = true) => {
      // in the language the preview chose (docs/spec/shell.md, Home › Templates › Preview language)
      const tab = createTemplateTab(meta, show && !ownEntry, lang, project)
      if (ownEntry) {
        historyReplace(`#/${tab.id}`, null)
        activate(tab.id)
      }
      return tab
    }
    if (!origin.new && !origin.insert) {
      close()
      make()
      return
    }
    // opened from an editor: the libraries' rule (docs/spec/libraries.md, 3); from the
    // Templates panel (insert), a template of its editor goes there, which asks how to use it
    const { chooseLibraryItem } = await import('../lib/library-choose')
    if (!ticket()) return
    await chooseLibraryItem(
      {
        editor: templateEditor(meta.category),
        name: meta.i18n?.[currentLang()]?.name ?? meta.name,
        load: async () => make,
        insert: async () => ({ library: 'templates', id: meta.id, lang }),
        ownEditorOnly: true,
      },
      origin,
      close,
      undefined,
      ticket,
    )
  }
  function seeAll(filters: Partial<GalleryFilters> = {}): void {
    galleryFilters = { ...GALLERY_DEFAULTS, ...filters }
    galleryOpen = true
    if (!dialog?.open) templateOpenings += 1
    showModalWhen(dialog, true)
  }
  function submitSearch(event: SubmitEvent): void {
    event.preventDefault()
    seeAll({ query: search.trim() })
  }
</script>

{#snippet templatePreview(meta: TemplateMeta)}
  {#key meta.id}
    {#await dialogs then module}
      {#if module}
        <module.TemplateLinkPreview
          {meta}
          library={galleryLibrary}
          onOpen={open}
          onClose={closePreview}
          address={(href) => withOrigin(href, origin)}
          {stylePicker}
        />
      {/if}
    {/await}
  {/key}
{/snippet}

{#snippet searchBox()}
  <form class="template-search" role="search" onsubmit={submitSearch}>
    <div class="search-field">
      <input
        id="template-search"
        type="search"
        enterkeyhint="search"
        placeholder={t('searchTemplates')}
        aria-label={t('searchTemplates')}
        bind:value={search}
      /><button
        type="submit"
        class="icon-button"
        aria-label={t('searchTemplates')}
        title={t('searchTemplates')}>{@html trustedHtml(movingIcon('search'))}</button
      >
    </div>
  </form>
{/snippet}

<svelte:window onhashchange={hashChanged} />

{#await language}
  <div
    class="templates-placeholder"
    data-home-section="templates"
    hidden={!visible}
    aria-hidden="true"
  ></div>
{:then}
  <section
    class="templates-section gladoffice-artboard"
    data-home-section="templates"
    hidden={!visible}
    aria-label={t('templates')}
  >
    <TemplateStrip
      title={t('templates')}
      {items}
      library={stripLibrary}
      onPreview={showPreview}
      total={galleryLibrary.index.length}
      styles={CATALOGUE_COUNTS.styles}
      onSeeAll={() => seeAll()}
      {chips}
      onCategory={(category) => seeAll({ category })}
      titleTools={sectionTools}
      headingTools={searchBox}
    />
  </section>
{/await}

<!-- over the gallery, inside its modal dialog: outside it would be inert -->
{#if linked && !galleryOpen}{@render templatePreview(linked)}{/if}

<dialog
  id="template-gallery"
  class="shell-dialog gladoffice-dialog gallery-dialog"
  aria-label={t('templateGallery')}
  bind:this={dialog}
  onclose={() => {
    galleryOpen = false
    left()
    leaveLink()
  }}
>
  <!-- the gallery's own heading names it -->
  <button
    data-close
    type="button"
    class="gladoffice-dialog-close gallery-dialog-close"
    aria-label={t('close')}
    onclick={() => dialog?.close()}
  ></button>
  {#if galleryOpen}
    <div class="gladoffice-artboard gallery-dialog-body template-gallery-body">
      {#await dialogs then module}
        {#if module}
          <module.TemplateGallery
            library={galleryLibrary}
            onPreview={showPreview}
            bind:filters={galleryFilters}
            {stylePicker}
          />
        {/if}
      {/await}
    </div>
    {#if linked}{@render templatePreview(linked)}{/if}
  {/if}
</dialog>
