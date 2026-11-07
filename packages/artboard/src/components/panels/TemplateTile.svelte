<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { editor } from '../../store/editorStore.svelte'
  import type { Page, Template, TemplateMeta } from '../../types'
  import { locale, localized, t } from '../../i18n'
  import { inlineTemplateImages } from '../../utils/inlineImages'
  import PageThumbnail from '../canvas/PageThumbnail.svelte'
  import { getEditorConfig } from '../config'
  import { nearView } from '@gladoffice/ui/in-view'
  import { errorToast, missingPictures } from '../overlays.svelte'
  import { chooseAndApply, previewPage } from './templates'
  import { BADGE_CLASS, cardBadges } from '../../gallery/facets'
  import { cachedTemplate, fetchTemplate, templateLang } from '../../gallery/templateCache'
  import { tileFontsReady } from './tileFonts'

  /**
   * A template in the panel: its palette as a placeholder, a live render of its first page
   * while it is near the screen. Scrolled far away it goes back to the placeholder (the
   * template stays cached), so a long scroll does not pile up hundreds of live pages.
   * Switched to the user's content (`withContent`), where applying it would keep the
   * document's content, the render is the current page's own content in the template's
   * design (docs/spec/template-semantics.md, Preview); otherwise none is computed.
   * The render waits for its fonts, which every tile near the screen loads in one batch
   * once the canvas is done (tileFonts.ts; docs/spec/editors.md, Canvas performance).
   */
  let {
    meta,
    template: own,
    withContent = false,
  }: { meta: TemplateMeta; template?: Template; withContent?: boolean } = $props()

  /** one of the user's own templates comes whole; the library's load on demand */
  const libraryLoad = getEditorConfig().templates?.load
  const loadTemplate = $derived(own ? async () => own : libraryLoad)
  /** the language the tile shows the template's text in (its own: '') */
  const lang = $derived(templateLang(meta, locale.current))
  let template = $state.raw<Template | null>(untrack(() => own ?? cachedTemplate(meta.id, lang)))
  let near = $state(false)
  const loc = $derived(localized(meta, locale.current))
  const placeholder = $derived(
    meta.palette.length >= 2
      ? `linear-gradient(135deg, ${meta.palette.join(', ')})`
      : (meta.palette[0] ?? '#f1f3f8'),
  )

  const load = () => {
    const wanted = lang
    if (!template && loadTemplate)
      fetchTemplate(meta.id, wanted, loadTemplate)
        .then((tpl) => {
          if (wanted === lang) template = tpl
        })
        .catch(() => undefined)
  }

  // the current page in the template's design, redrawn a moment after the page changes
  let preview = $state.raw<Page | null>(null)
  $effect(() => {
    if (!withContent) {
      preview = null
      return
    }
    const tpl = template
    const doc = editor.doc
    const index = editor.pageIndex
    if (!tpl || !near || editor.masterView) return
    let alive = true
    const timer = setTimeout(
      () =>
        void previewPage(doc, index, tpl)
          .then((page) => {
            if (alive) preview = page
          })
          .catch(() => undefined),
      untrack(() => preview) ? 400 : 0,
    )
    return () => {
      alive = false
      clearTimeout(timer)
    }
  })
  const shown = $derived(
    preview
      ? { page: preview, width: editor.doc.width, height: editor.doc.height }
      : template
        ? { page: template.pages[0]!, width: template.width, height: template.height }
        : null,
  )

  // the fonts of the first page shown, loaded with the other tiles' (see tileFonts.ts)
  let fontsIn = $state(false)
  $effect(() => {
    const page = shown?.page
    if (fontsIn || !page || !near) return
    let alive = true
    void tileFontsReady(page).then(() => {
      if (alive) fontsIn = true
    })
    return () => {
      alive = false
    }
  })

  // the UI language changed: show the template in the new one
  $effect(() => {
    const now = lang
    if (own) return
    untrack(() => {
      const cached = cachedTemplate(meta.id, now)
      if (cached === template) return
      template = cached
      if (near) load()
    })
  })

  const use = async () => {
    if (!loadTemplate || editor.masterView) return
    let full: Template
    try {
      full = template ?? (await fetchTemplate(meta.id, lang, loadTemplate))
    } catch (error) {
      errorToast(t('Could not load template'), error)
      return
    }
    const load = loadTemplate
    await chooseAndApply(await inlineTemplateImages(full, fetch, missingPictures), {
      meta,
      loaded: lang,
      // another of the template's languages, chosen in the dialog
      load: async (code) =>
        inlineTemplateImages(
          await fetchTemplate(meta.id, templateLang(meta, code), load),
          fetch,
          missingPictures,
        ),
    })
  }
</script>

<button
  {@attach nearView(
    (n) => {
      near = n
      if (n) load()
    },
    { rootMargin: '400px' },
  )}
  type="button"
  title={loc.description ?? loc.name}
  disabled={!!editor.masterView}
  onclick={() => void use()}
  class="group flex min-w-0 flex-col text-left"
>
  <div
    class="relative w-full overflow-hidden rounded-lg border border-ink-100 bg-ink-50 transition-shadow group-hover:shadow-[0_4px_16px_-4px_rgba(31,35,45,0.25)] group-hover:ring-1 group-hover:ring-brand-300"
    style:aspect-ratio="{shown?.width ?? meta.width} / {shown?.height ?? meta.height}"
    style:max-height="220px"
  >
    <div class="tile-render flex h-full w-full items-center justify-center">
      {#if shown && near && fontsIn}
        <PageThumbnail
          page={shown.page}
          width={shown.width}
          height={shown.height}
          targetWidth={132}
          defer
        />
      {:else}
        <div class="h-full w-full" style:background={placeholder}></div>
      {/if}
    </div>
    <!-- the gallery card's page badges -->
    <span class="absolute bottom-1 right-1 flex gap-1">
      {#each cardBadges(meta, ['pages']) as badge (badge.text)}
        <span class={BADGE_CLASS}>{t(badge.text, badge.params)}</span>
      {/each}
    </span>
  </div>
  <div class="mt-1 truncate text-[11px] text-ink-500">{loc.name}</div>
</button>

<style>
  /* a tile's render lays out on its own: drawing it never lays out the editor around it
     (docs/spec/editors.md, Canvas performance). Its size is its box's (the aspect ratio);
     Chromium makes it a layout boundary only as the child of a plain block, not of a flex
     box, hence the block box around it */
  .tile-render {
    contain: strict;
  }
</style>
