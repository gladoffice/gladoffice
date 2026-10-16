<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import PageThumbnail from '../components/canvas/PageThumbnail.svelte'
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { nearView } from '@gladoffice/ui/in-view'
  import { ensureDocumentFonts } from '../fonts/loader'
  import { locale, localized, t } from '../i18n'
  import type { Template, TemplateMeta } from '../types'
  import { cachedTemplate, fetchTemplate, templateLang } from './templateCache'
  import TemplatePreview from './TemplatePreview.svelte'
  import { BADGE_CLASS, DEFAULT_TEMPLATE_VIEW, cardBadges, type CardBadge } from './facets'

  /**
   * Lazy template card: a palette placeholder until it scrolls into view, then a live
   * render of page 1. A click (or Enter) calls `onOpen`; the eye button previews every page.
   */
  let {
    meta,
    library,
    onOpen,
    badges = DEFAULT_TEMPLATE_VIEW.badges,
    height,
    previewActions,
  }: {
    meta: TemplateMeta
    library: TemplateLibrary
    /** open the template as a new design (the host decides how) */
    onOpen: (meta: TemplateMeta) => void | Promise<void>
    /** facet ids whose badges the card shows (see facets.ts) */
    badges?: string[]
    /**
     * a fixed card height in px (a row of cards); the width follows the template,
     * within 0.6–2.2 so a long page shows its top and a banner stays short
     */
    height?: number
    /** the host's controls in the preview (see TemplatePreview `actions`) */
    previewActions?: Snippet<[TemplateMeta]>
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
  let busy = $state(false)
  let previewing = $state(false)
  let bounds = $state<DOMRectReadOnly>()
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
      if (!cached && (near || previewing)) loadOnSight()
    })
  })

  function loadOnSight() {
    if (template) return
    // make sure the fonts used by the preview are requested
    void ensureLoaded()
      .then((tpl) => ensureDocumentFonts(tpl))
      .catch(() => undefined)
  }

  // a second click while the host is still opening the first one is ignored
  const use = async () => {
    if (busy) return
    busy = true
    try {
      await onOpen(meta)
    } finally {
      busy = false
    }
  }

  const openPreview = () => {
    previewing = true
    void ensureLoaded().catch(() => undefined)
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
    onclick={() => void use()}
    onkeydown={(e) => {
      if (e.target !== e.currentTarget) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        void use()
      }
    }}
    data-testid="template-card"
    class="group block cursor-pointer text-left {height ? 'w-max' : 'w-full'}"
    title="{loc.name} — {category}"
  >
    <div
      data-card-frame
      data-ratio={ratio}
      class="relative overflow-hidden rounded-xl border border-ink-100 bg-ink-50 shadow-sm transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-lg {height
        ? ''
        : 'w-full'}"
      style:aspect-ratio={height ? `${ratio}` : `${meta.width} / ${meta.height}`}
      style:height={height ? `${height}px` : undefined}
      style:max-height={height ? undefined : '340px'}
    >
      {#if template && near}
        <!-- fill the card box with a scaled live render of page 1 -->
        <div bind:contentRect={bounds} class="h-full w-full">
          {#if width > 0}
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
      <div
        class="pointer-events-none absolute inset-0 flex items-end justify-center bg-gradient-to-t from-scrim/50 via-transparent to-transparent opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
      >
        <span
          class="mb-3 rounded-full bg-brand-600 px-3 py-1.5 text-xs font-bold text-on-brand shadow"
        >
          {busy ? t('Opening…') : t('Click to edit')}
        </span>
      </div>
      <button
        type="button"
        aria-label={t('Preview')}
        title={t('Preview')}
        onclick={(e) => {
          e.stopPropagation()
          openPreview()
        }}
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.stopPropagation()
            e.preventDefault()
            openPreview()
          }
        }}
        class="absolute bottom-2 right-2 grid h-8 w-8 place-items-center rounded-full bg-surface/95 text-ink-700 opacity-0 shadow transition-opacity hover:text-brand-700 focus:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      </button>
    </div>
    <div
      class="mt-1.5 px-0.5"
      style:max-width={height ? `${Math.round(height * ratio)}px` : undefined}
    >
      <p class="truncate text-[13px] font-medium text-ink-800">{loc.name}</p>
      <p class="text-[11px] text-ink-400">{category}</p>
    </div>
  </div>
  {#if previewing}
    <TemplatePreview
      {meta}
      {template}
      {busy}
      categoryLabel={library.categoryLabel}
      onUse={() => void use()}
      onClose={() => (previewing = false)}
      actions={previewActions}
    />
  {/if}
</div>
