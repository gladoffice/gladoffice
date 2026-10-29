<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Loaded after first paint: the template catalogue and gallery never weigh on
  // the shell's initial bundle.
  import type { Snippet } from 'svelte'
  import { untrack } from 'svelte'
  import '@gladoffice/artboard/styles.css'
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
  import {
    templateLibrary,
    CATALOGUE_COUNTS,
    FEATURED,
    SHELF_CANDIDATES,
    SHELF_CATEGORIES as categories,
    SHELF_POOL,
  } from '@gladoffice/templates'
  import type { StylePickerService } from '@gladoffice/artboard/style-picker'
  import { catalogCategories } from '@gladoffice/artboard/template-search'
  import { readHashRoute, templateRoute } from '../file-kind'
  import { stylePickerService } from '../style-service'
  import { icon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { notify } from '../lib/notices.svelte'
  import { theme } from '../lib/theme.svelte'
  import { ui } from '../lib/ui.svelte'
  import { activate, createTab } from '../lib/workspace.svelte'

  let { visible = true, sectionTools }: { visible?: boolean; sectionTools?: Snippet } = $props()

  // One template from each of the featured categories, one scrolling row, taking turns
  // by the local date (docs/spec/shell.md, Home › Templates › Home strip); the same
  // categories are chips, ordered by catalogue counts. The date is the day Home loaded.
  const today = new Date()
  const curated = Object.values(FEATURED).flat()
  const chips = catalogCategories({ index: templateLibrary.index, categories })
  const items = $derived(
    pickOnePerCategory(SHELF_CANDIDATES, {
      categories,
      locale: currentLang(),
      curated,
      pool: SHELF_POOL,
      date: today,
    }),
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
  let search = $state('')
  /**
   * the template whose preview is open: chosen on a card or named by a link
   * (docs/spec/shell.md, Home › Templates › Cards and Links)
   */
  let linked = $state<TemplateMeta>()
  /** whether opening the preview added the history entry its address is in */
  let previewEntry = false
  let copied = $state<string>()
  /** the gallery's Style filter (docs/spec/shell.md, Home › Templates › Gallery filters) */
  let stylePicker = $state.raw<StylePickerService>()
  void stylePickerService().then((service) => (stylePicker = service))

  // Keep Home's reserved space until the strip can render in the shell's language.
  const language = $derived(setLang(currentLang()))
  $effect(() => setTheme(theme.effective))

  // A template link: its preview, the gallery, or a notice when it names nothing.
  $effect(() => {
    const link = ui.templateLink
    if (!link) return
    untrack(() => {
      ui.templateLink = undefined
      if (!link.id) {
        const filters = knownFilters(link.params)
        // Back from a preview over the gallery: the same filters keep the gallery's place
        if (!galleryOpen) seeAll(filters)
        else if (encodeGalleryFilters(filters) !== encodeGalleryFilters(galleryFilters))
          galleryFilters = filters
        return
      }
      const summary = templateLibrary.index.find((meta) => meta.id === link.id)
      if (!summary) {
        notify(() => t('templateNotFound'), true)
        leaveLink()
      } else {
        // through loadCatalog, so the card gets its name in the reader's language too
        void loadDialogs()
          .then(({ loadCatalog }) => loadCatalog(templateLibrary, [summary.category]))
          .then((metas) => {
            if (templateRoute(readHashRoute(location.hash))?.id === link.id)
              linked = metas.find((meta) => meta.id === link.id)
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
    // the gallery added this entry: Back returns to where it was opened
    if (galleryEntry) history.back()
    else history.replaceState(null, '', '#/home')
  }
  /** whether opening the gallery added the history entry its address is in */
  let galleryEntry = false

  /** an address's filters; an unknown category is the Template library */
  function knownFilters(params = ''): GalleryFilters {
    const filters = decodeGalleryFilters(params)
    const { category } = filters
    if (category && !templateLibrary.index.some((meta) => meta.category === category))
      delete filters.category
    return filters
  }

  // The gallery's address follows its filters, so it can be shared or reloaded.
  $effect(() => {
    if (!galleryOpen) return
    const address = galleryHref(galleryFilters)
    untrack(() => {
      if (location.hash === address) return
      if (templateRoute(readHashRoute(location.hash))) history.replaceState(null, '', address)
      else {
        history.pushState(null, '', address)
        galleryEntry = true
      }
    })
  })

  /** Back, Forward or an edited address that leaves a preview or the gallery closes it. */
  function hashChanged(): void {
    const link = templateRoute(readHashRoute(location.hash))
    if (linked && link?.id !== linked.id) {
      linked = undefined
      previewEntry = false
    }
    if (dialog?.open && !link) {
      galleryEntry = false
      dialog.close()
    }
  }

  /** A card was chosen: its preview, at the template's own address. */
  function showPreview(meta: TemplateMeta): void {
    // Keep the current preview while the user acts on it.
    if (linked) return
    history.pushState(null, '', templateHref(meta.id))
    previewEntry = true
    linked = meta
  }
  /** The preview closes: back to the address it was opened from. */
  function closePreview(): void {
    linked = undefined
    if (!templateRoute(readHashRoute(location.hash))?.id) return
    if (previewEntry) {
      previewEntry = false
      history.back()
    } else if (galleryOpen) history.replaceState(null, '', galleryHref(galleryFilters))
    else leaveLink()
  }
  /**
   * Use this template. History ends [..., where the preview was opened, the design]:
   * a preview a card opened gives its own entry to the design's tab; a preview a link
   * opened leaves Home's or the gallery's address under the design's. Back from the
   * design never reopens the preview, and no Back is a step that changes nothing.
   */
  function open(meta: TemplateMeta, lang: string): void {
    const named = !!templateRoute(readHashRoute(location.hash))?.id
    const ownEntry = named && previewEntry
    if (named && !ownEntry)
      history.replaceState(null, '', galleryOpen ? galleryHref(galleryFilters) : '#/home')
    dialog?.close()
    linked = undefined
    previewEntry = false
    // in the language the preview chose (docs/spec/shell.md, Home › Templates › Preview language)
    const tab = createTab('design', undefined, undefined, !ownEntry, meta.id, undefined, lang)
    if (ownEntry) {
      history.replaceState(null, '', `#/${tab.id}`)
      activate(tab.id)
    }
  }
  function seeAll(filters: Partial<GalleryFilters> = {}): void {
    galleryFilters = { ...GALLERY_DEFAULTS, ...filters }
    galleryOpen = true
    if (!dialog?.open) dialog?.showModal()
  }
  function submitSearch(event: SubmitEvent): void {
    event.preventDefault()
    seeAll({ query: search.trim() })
  }

  async function copyLink(meta: TemplateMeta): Promise<void> {
    const link = `${location.origin}${location.pathname}${templateHref(meta.id)}`
    try {
      await navigator.clipboard.writeText(link)
      copied = meta.id
      setTimeout(() => {
        if (copied === meta.id) copied = undefined
      }, 2000)
    } catch {
      notify(() => t('copyLinkFailed', { link }), true)
    }
  }
</script>

{#snippet linkButton(meta: TemplateMeta)}
  <button type="button" class="quiet-button template-link-button" onclick={() => copyLink(meta)}
    ><svg
      class="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      ><path
        d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"
      /></svg
    ><span aria-live="polite">{copied === meta.id ? t('linkCopied') : t('copyTemplateLink')}</span
    ></button
  >
{/snippet}

{#snippet templatePreview(meta: TemplateMeta)}
  {#key meta.id}
    {#await dialogs then module}
      {#if module}
        <module.TemplateLinkPreview
          {meta}
          library={templateLibrary}
          onOpen={open}
          onClose={closePreview}
          actions={linkButton}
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
        title={t('searchTemplates')}>{@html icon('search')}</button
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
      library={templateLibrary}
      onPreview={showPreview}
      total={CATALOGUE_COUNTS.templates}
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
  class="shell-dialog template-dialog"
  aria-label={t('templateGallery')}
  bind:this={dialog}
  onclose={() => {
    galleryOpen = false
    leaveLink()
    galleryEntry = false
  }}
>
  <!-- the gallery's own heading names it -->
  <button
    class="icon-button template-dialog-close"
    aria-label={t('close')}
    onclick={() => dialog?.close()}>{@html icon('close')}</button
  >
  {#if galleryOpen}
    <div class="gladoffice-artboard template-gallery-body">
      {#await dialogs then module}
        {#if module}
          <module.TemplateGallery
            library={templateLibrary}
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
