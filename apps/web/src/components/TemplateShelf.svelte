<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Loaded after first paint: the template catalogue and gallery never weigh on
  // the shell's initial bundle.
  import { untrack } from 'svelte'
  import '@gladoffice/artboard/styles.css'
  import {
    TemplateGallery,
    TemplateLinkPreview,
    TemplateStrip,
    pickOnePerCategory,
    setLang,
    setTheme,
    type TemplateMeta,
  } from '@gladoffice/artboard/gallery'
  import { templateLibrary, SHELF_CANDIDATES } from '@gladoffice/templates'
  import { readHashRoute, templateRoute } from '../file-kind'
  import { icon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { notify } from '../lib/notices.svelte'
  import { theme } from '../lib/theme.svelte'
  import { ui } from '../lib/ui.svelte'
  import { createTab } from '../lib/workspace.svelte'

  // One template from each of the most used categories, one scrolling row; the
  // same categories are chips that open the gallery there.
  const categories = [
    'presentation',
    'social-post',
    'poster',
    'flyer',
    'resume',
    'invitation',
    'infographic',
    'business-card',
    'website',
    'mobile-app',
    'social-story',
    'certificate',
  ]
  const items = $derived(
    pickOnePerCategory(SHELF_CANDIDATES, { categories, locale: currentLang() }),
  )
  let dialog = $state<HTMLDialogElement>()
  let galleryOpen = $state(false)
  let galleryCategory = $state<string | undefined>()
  let galleryQuery = $state('')
  let search = $state('')
  /** the template a link names (docs/spec/shell.md, Home › Templates › Links) */
  let linked = $state<TemplateMeta>()
  let copied = $state<string>()

  $effect(() => void setLang(currentLang()))
  $effect(() => setTheme(theme.effective))

  // A template link: its preview, the gallery, or a notice when it names nothing.
  $effect(() => {
    const link = ui.templateLink
    if (!link) return
    untrack(() => {
      ui.templateLink = undefined
      if (!link.id) return seeAll()
      const summary = templateLibrary.index.find((meta) => meta.id === link.id)
      if (!summary) {
        notify(() => t('templateNotFound'), true)
        leaveLink()
      } else {
        void templateLibrary
          .loadCategory(summary.category)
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
    if (templateRoute(readHashRoute(location.hash))) history.replaceState(null, '', '#/home')
  }

  function open(meta: TemplateMeta): void {
    dialog?.close()
    linked = undefined
    createTab('design', undefined, undefined, true, meta.id)
  }
  function seeAll(category?: string, query = ''): void {
    galleryCategory = category
    galleryQuery = query
    galleryOpen = true
    if (!dialog?.open) dialog?.showModal()
  }
  function submitSearch(event: SubmitEvent): void {
    event.preventDefault()
    seeAll(undefined, search.trim())
  }

  async function copyLink(meta: TemplateMeta): Promise<void> {
    const link = `${location.origin}${location.pathname}#/templates/${encodeURIComponent(meta.id)}`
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

{#snippet searchBox()}
  <form class="template-search" role="search" onsubmit={submitSearch}>
    <label class="search-field"
      >{@html icon('search')}<input
        id="template-search"
        type="search"
        enterkeyhint="search"
        placeholder={t('searchTemplates')}
        aria-label={t('searchTemplates')}
        bind:value={search}
      /></label
    >
  </form>
{/snippet}

<section class="templates-section gladoffice-artboard" aria-label={t('templates')}>
  <TemplateStrip
    title={t('templates')}
    {items}
    library={templateLibrary}
    onOpen={open}
    total={templateLibrary.index.length}
    onSeeAll={() => seeAll()}
    chips={categories}
    onCategory={seeAll}
    previewActions={linkButton}
    headingTools={searchBox}
  />
</section>

{#if linked}
  <TemplateLinkPreview
    meta={linked}
    library={templateLibrary}
    onOpen={open}
    onClose={() => {
      linked = undefined
      leaveLink()
    }}
    actions={linkButton}
  />
{/if}

<dialog
  id="template-gallery"
  class="shell-dialog template-dialog"
  aria-label={t('templateGallery')}
  bind:this={dialog}
  onclose={() => {
    galleryOpen = false
    leaveLink()
  }}
>
  <div class="ai-dialog-heading">
    <h2>{t('templateGallery')}</h2>
    <button class="icon-button" aria-label={t('close')} onclick={() => dialog?.close()}
      >{@html icon('close')}</button
    >
  </div>
  {#if galleryOpen}
    <div class="gladoffice-artboard template-gallery-body">
      <TemplateGallery
        library={templateLibrary}
        onOpen={open}
        bind:category={galleryCategory}
        bind:query={galleryQuery}
        previewActions={linkButton}
      />
    </div>
  {/if}
</dialog>
