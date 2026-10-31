<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { nearView } from '@gladoffice/ui/in-view'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { ensureDocumentFonts } from '../fonts/loader'
  import { locale, localized, t } from '../i18n'
  import type { Template, TemplateMeta } from '../types'
  import { cachedTemplate, fetchTemplate, templateLang } from './templateCache'
  import { DEFAULT_TEMPLATE_VIEW, cardBadges, type CardBadge } from './facets'
  import { templateHref } from './galleryUrl'

  /**
   * Lazy template card: a palette placeholder until it scrolls into view, then a live
   * render of page 1. The whole card is one link to the template's address: a plain click
   * (or Enter, or Space) calls `onPreview`, and the host shows the template's preview, where
   * it can be used; a modified click is the browser's (a new tab on that address).
   */
  let {
    meta,
    library,
    onPreview,
    badges = DEFAULT_TEMPLATE_VIEW.badges,
    height,
  }: {
    meta: TemplateMeta
    library: TemplateLibrary
    /** show the template's preview (the host decides how) */
    onPreview: (meta: TemplateMeta) => void
    /** facet ids whose caption items the card shows (see facets.ts) */
    badges?: string[]
    /**
     * a fixed card height in px (a row of cards); the width follows the template,
     * within 0.6–2.2 so a long page shows its top and a banner stays short
     */
    height?: number
  } = $props()

  /**
   * Fixed card shapes by category (docs/spec/shell.md, Card shapes): a phone screen is 9:16
   * and a website 16:10, on Home and in the gallery; the render shows the top of page 1.
   */
  const SHAPES: Record<string, { ratio: number; css: string }> = {
    'mobile-app': { ratio: 9 / 16, css: '9 / 16' },
    website: { ratio: 16 / 10, css: '16 / 10' },
  }
  /** the gallery's tallest card */
  const MAX_HEIGHT = 340
  /** a website card scrolls at this many page px a second, for at most MAX_SCROLL s */
  const SCROLL_SPEED = 600
  const MAX_SCROLL = 8

  const shape = $derived(SHAPES[meta.category])
  const ratio = $derived(
    shape?.ratio ??
      (height ? Math.min(2.2, Math.max(0.6, meta.width / meta.height)) : meta.width / meta.height),
  )

  const shown = $derived(cardBadges(meta, badges))
  const badgeText = (badge: CardBadge) => (badge.raw ? badge.text : t(badge.text, badge.params))
  const separator = ' · '

  const loc = $derived(localized(meta, locale.current))
  const category = $derived(t(library.categoryLabel?.(meta.category) ?? meta.category))
  /** the language the card shows the template's text in (its own: '') */
  const lang = $derived(templateLang(meta, locale.current))
  let template = $state.raw<Template | null>(untrack(() => cachedTemplate(meta.id, lang)))
  let bounds = $state<DOMRectReadOnly>()
  const width = $derived(bounds?.width ?? 0)
  /** near the screen: a live render; far away, the placeholder (the template stays cached) */
  let near = $state(false)
  /** a website card's first hover asks for the whole first page (drawn only then) */
  let full = $state(false)
  const website = $derived(meta.category === 'website')
  const pageHeight = $derived(template ? (template.pages[0]?.height ?? template.height) : 0)
  /** how far (page px) the hover scroll goes: the page below the first screen the card shows */
  const scrollBy = $derived(
    website && template ? Math.max(0, pageHeight - template.width / ratio) : 0,
  )
  const scrollTime = $derived(Math.min(MAX_SCROLL, scrollBy / SCROLL_SPEED))
  let PageThumbnail = $state<typeof import('../components/canvas/PageThumbnail.svelte').default>()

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

  const reducedMotion = () =>
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  function loadOnSight() {
    if (template && PageThumbnail) return
    // Start the JSON request before loading the renderer; offscreen cards need neither.
    const content = ensureLoaded().then((tpl) =>
      ensureDocumentFonts({ pages: tpl.pages.slice(0, 1) }),
    )
    void Promise.all([content, import('../components/canvas/PageThumbnail.svelte')])
      .then(async ([, renderer]) => {
        // Each preview gets its own task after a paint, instead of mounting the whole row.
        await new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
        PageThumbnail = renderer.default
      })
      .catch(() => undefined)
  }
</script>

<div class="gladoffice-artboard" data-theme={host.theme} style="display: contents">
  <a
    {@attach nearView(
      (n) => {
        near = n
        if (n) loadOnSight()
      },
      { rootMargin: '300px' },
    )}
    href={templateHref(meta.id)}
    onpointerenter={(e) => {
      if (scrollBy > 0 && e.pointerType === 'mouse' && !reducedMotion()) full = true
    }}
    aria-label={loc.name}
    aria-haspopup="dialog"
    onclick={(e) => {
      if (!plainClick(e)) return
      e.preventDefault()
      onPreview(meta)
    }}
    onkeydown={(e) => {
      // Ctrl+Enter and the like are the browser's
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        e.stopPropagation()
        onPreview(meta)
      }
    }}
    data-testid="template-card"
    class="group block min-w-0 cursor-pointer text-start focus-visible:outline-none {height
      ? 'w-max'
      : 'w-full'}"
    style:max-width={!height && shape && shape.ratio < 1
      ? `${MAX_HEIGHT * shape.ratio}px`
      : undefined}
    style:margin-inline={!height && shape && shape.ratio < 1 ? 'auto' : undefined}
    title="{loc.name} — {category}"
  >
    <div
      data-card-frame
      data-ratio={ratio}
      class="relative overflow-hidden rounded-xl border border-ink-100 bg-ink-50 shadow-sm transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-lg group-focus-visible:ring-2 group-focus-visible:ring-brand-500 {height
        ? ''
        : 'w-full'}"
      style:aspect-ratio={height ? `${ratio}` : (shape?.css ?? `${meta.width} / ${meta.height}`)}
      style:height={height ? `${height}px` : undefined}
      style:max-height={height ? undefined : `${MAX_HEIGHT}px`}
      style:--card-scroll={scrollBy > 0
        ? `${((-100 * scrollBy) / pageHeight).toFixed(3)}%`
        : undefined}
      style:--card-scroll-time={scrollBy > 0 ? `${+scrollTime.toFixed(2)}s` : undefined}
      data-card-full={full || undefined}
    >
      {#if template && near && PageThumbnail}
        <!-- fill the card box with a scaled live render of page 1 -->
        <div bind:contentRect={bounds} class="h-full w-full">
          {#if width > 0}
            <div class="card-scroll">
              <PageThumbnail
                page={template.pages[0]}
                width={template.width}
                height={full ? pageHeight : template.height}
                targetWidth={width}
              />
            </div>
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
    </div>
    <div
      data-card-caption
      class="mt-1.5 px-0.5"
      style:max-width={height ? `${Math.round(height * ratio)}px` : undefined}
    >
      <div class="truncate text-[13px] font-medium leading-4 text-ink-800">{loc.name}</div>
      <div data-card-meta class="mt-0.5 truncate text-[11px] leading-4 text-ink-500">
        <span dir="auto">{category}</span>{#each shown as badge (badge.text)}{separator}<span
            dir="auto"
            title={badge.title ? t(badge.title, badge.titleParams) : undefined}
            >{badgeText(badge)}</span
          >{/each}
      </div>
    </div>
  </a>
</div>

<style>
  /* a website card's hover scroll (docs/spec/shell.md, Card shapes): back to the top quickly */
  .card-scroll {
    transition: transform 0.6s ease-out;
  }
  @media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
    a:hover .card-scroll {
      transform: translateY(var(--card-scroll, 0));
      transition: transform var(--card-scroll-time, 0s) ease-in-out;
      will-change: transform;
    }
  }
</style>
