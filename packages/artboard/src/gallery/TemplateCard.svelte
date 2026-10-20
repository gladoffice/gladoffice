<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import PageThumbnail from '../components/canvas/PageThumbnail.svelte'
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { nearView } from '@gladoffice/ui/in-view'
  import { ensureDocumentFonts } from '../fonts/loader'
  import { locale, localized, t } from '../i18n'
  import type { Template, TemplateMeta } from '../types'
  import { cachedTemplate, fetchTemplate, templateLang } from './templateCache'
  import { BADGE_CLASS, DEFAULT_TEMPLATE_VIEW, cardBadges, type CardBadge } from './facets'
  import type { PreviewStyle, StylePreviewService } from '../stylepicker/previews'
  import StylePreview from '../stylepicker/StylePreview.svelte'
  import { templatePreviewDoc } from '../stylepicker/templateDoc'

  /**
   * Lazy template card: a palette placeholder until it scrolls into view, then a live
   * render of page 1. The whole card is one control: a click (or Enter, or Space) calls
   * `onPreview`, and the host shows the template's preview, where it can be used.
   */
  let {
    meta,
    library,
    onPreview,
    badges = DEFAULT_TEMPLATE_VIEW.badges,
    height,
    style,
    previews,
    fillPictures,
  }: {
    meta: TemplateMeta
    library: TemplateLibrary
    /** show the template's preview (the host decides how) */
    onPreview: (meta: TemplateMeta) => void
    /** facet ids whose badges the card shows (see facets.ts) */
    badges?: string[]
    /**
     * a fixed card height in px (a row of cards); the width follows the template,
     * within 0.6–2.2 so a long page shows its top and a banner stays short
     */
    height?: number
    /** show page 1 in this visual style (the gallery's style bar), styled by `previews` */
    style?: PreviewStyle
    previews?: StylePreviewService
    /**
     * the template with its pictures chosen for `style` (docs/spec/editors.md, Pictures for
     * a style); the card shows it once ready
     */
    fillPictures?: (template: Template) => Promise<Template>
  } = $props()

  const ratio = $derived(
    height ? Math.min(2.2, Math.max(0.6, meta.width / meta.height)) : meta.width / meta.height,
  )

  const shown = $derived(cardBadges(meta, badges))
  const badgeText = (badge: CardBadge) => (badge.raw ? badge.text : t(badge.text, badge.params))

  const loc = $derived(localized(meta, locale.current))
  const category = $derived(t(library.categoryLabel?.(meta.category) ?? meta.category))
  /** the language the card shows the template's text in (its own: '') */
  const lang = $derived(templateLang(meta, locale.current))
  let template = $state.raw<Template | null>(untrack(() => cachedTemplate(meta.id, lang)))
  let bounds = $state<DOMRectReadOnly>()
  // the template with the style's pictures, when the gallery fills them
  let filled = $state.raw<Template | null>(null)
  $effect(() => {
    const loaded = template
    const fill = fillPictures
    filled = null
    if (!loaded || !style || !fill) return
    let alive = true
    fill(loaded).then(
      (result) => alive && (filled = result),
      () => alive && (filled = loaded),
    )
    return () => {
      alive = false
    }
  })
  /** the template as a document for the style engine (made once per loaded template) */
  const styleDoc = $derived.by(() => {
    if (!template || !style || !previews) return null
    if (!fillPictures) return templatePreviewDoc(template)
    return filled ? templatePreviewDoc(filled) : null
  })
  const width = $derived(bounds?.width ?? 0)
  /** near the screen: a live render; far away, the placeholder (the template stays cached) */
  let near = $state(false)

  const ensureLoaded = async () => {
    const wanted = lang
    const loaded = await fetchTemplate(meta.id, wanted, (...args) => library.load(...args))
    // a card whose language changed meanwhile keeps the newer load
    if (wanted === lang) template = loaded
    return loaded
  }

  // the UI language changed: show the template in the new one (drawn again when in view)
  $effect(() => {
    const now = lang
    untrack(() => {
      const cached = cachedTemplate(meta.id, now)
      if (cached === template) return
      template = cached
      if (!cached && near) loadOnSight()
    })
  })

  function loadOnSight() {
    if (template) return
    // make sure the fonts used by the preview are requested
    void ensureLoaded()
      .then((tpl) => ensureDocumentFonts(tpl))
      .catch(() => undefined)
  }
</script>

<div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
  <div
    {@attach nearView(
      (n) => {
        near = n
        if (n) loadOnSight()
      },
      { rootMargin: '300px' },
    )}
    role="button"
    tabindex="0"
    aria-label={loc.name}
    aria-haspopup="dialog"
    onclick={() => onPreview(meta)}
    onkeydown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onPreview(meta)
      }
    }}
    data-testid="template-card"
    class="group block cursor-pointer text-left focus-visible:outline-none {height
      ? 'w-max'
      : 'w-full'}"
    title="{loc.name} — {category}"
  >
    <div
      data-card-frame
      data-ratio={ratio}
      class="relative overflow-hidden rounded-xl border border-ink-100 bg-ink-50 shadow-sm transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-lg group-focus-visible:ring-2 group-focus-visible:ring-brand-500 {height
        ? ''
        : 'w-full'}"
      style:aspect-ratio={height ? `${ratio}` : `${meta.width} / ${meta.height}`}
      style:height={height ? `${height}px` : undefined}
      style:max-height={height ? undefined : '340px'}
    >
      {#if template && near}
        <!-- fill the card box with a scaled live render of page 1 -->
        <div bind:contentRect={bounds} class="h-full w-full">
          {#if width > 0 && styleDoc && style && previews}
            {#snippet asDesigned()}
              <PageThumbnail
                page={template!.pages[0]}
                width={template!.width}
                height={template!.height}
                targetWidth={width}
              />
            {/snippet}
            <StylePreview
              doc={styleDoc}
              page={0}
              {style}
              {previews}
              {width}
              maxAspect={10}
              fallback={asDesigned}
            />
          {:else if width > 0}
            <PageThumbnail
              page={template.pages[0]}
              width={template.width}
              height={template.height}
              targetWidth={width}
            />
          {/if}
        </div>
      {:else}
        <!-- template data: its own palette, not a chrome color -->
        <div
          class="h-full w-full"
          style:background="linear-gradient(135deg, {meta.palette[0] ?? '#eee'}, {meta.palette[1] ??
            meta.palette[0] ??
            '#ddd'})"
        ></div>
      {/if}
      {#each ['start', 'end'] as const as corner (corner)}
        {#if shown.some((badge) => badge.corner === corner)}
          <span
            class="pointer-events-none absolute top-1.5 flex gap-1 {corner === 'start'
              ? 'left-1.5'
              : 'right-1.5'}"
          >
            {#each shown.filter((badge) => badge.corner === corner) as badge (badge.text)}
              <span
                class={BADGE_CLASS}
                title={badge.title ? t(badge.title, badge.titleParams) : undefined}
                >{badgeText(badge)}</span
              >
            {/each}
          </span>
        {/if}
      {/each}
    </div>
    <div
      class="mt-1.5 px-0.5"
      style:max-width={height ? `${Math.round(height * ratio)}px` : undefined}
    >
      <p class="truncate text-[13px] font-medium text-ink-800">{loc.name}</p>
      <p class="text-[11px] text-ink-400">{category}</p>
    </div>
  </div>
</div>
