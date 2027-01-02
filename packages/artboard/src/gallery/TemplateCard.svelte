<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts" module>
  import { nextPaint } from '@gladoffice/platform/yield-to-main'

  let turn = Promise.resolve()
  /**
   * A card's turn to draw, once the card before is painted: no card's picture waits for the
   * whole row and its fonts. One that is not `near` takes no frame.
   */
  const nextTurn = (near: () => boolean) =>
    (turn = turn.then(() => (near() ? nextPaint() : undefined)))
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import type { TemplateLibrary } from '../components/config'
  import { host } from '../components/host.svelte'
  import { nearView } from '@gladoffice/ui/in-view'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { ensureDocumentFonts } from '../fonts/loader'
  import { CJK_RE } from '../search/lexicon-shards.mjs'
  import { motionLevel } from '../animation/motion-level'
  import { locale, localized, t } from '../i18n'
  import type { Template, TemplateMeta } from '../types'
  import { cachedTemplate, fetchTemplate, templateLang } from './templateCache'
  import { DEFAULT_TEMPLATE_VIEW, cardBadges, type CardBadge } from './facets'
  import { templateHref } from './galleryUrl'
  import { CARD_SHAPES, rowCardRatio } from '../utils/card-ratio'
  import { pageAbove } from '../utils/geometry'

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

  /** the gallery's tallest card */
  const MAX_HEIGHT = 340
  /** a website card scrolls at this many page px a second, for at most MAX_SCROLL s */
  const SCROLL_SPEED = 600
  const MAX_SCROLL = 8
  /** a mobile app card shows its next screen this often (ms), up to MAX_SCREENS screens */
  const SCREEN_TIME = 1200
  const MAX_SCREENS = 6

  const shape = $derived(CARD_SHAPES[meta.category])
  const ratio = $derived(height ? rowCardRatio(meta) : (shape?.ratio ?? meta.width / meta.height))

  const shown = $derived(cardBadges(meta, badges))
  const badgeText = (badge: CardBadge) => (badge.raw ? badge.text : t(badge.text, badge.params))
  const separator = ' · '

  const loc = $derived(localized(meta, locale.current))
  const category = $derived(t(library.categoryLabel?.(meta.category) ?? meta.category))
  const details = $derived([category, ...shown.map(badgeText)])
  // Label in name (WCAG 2.5.3; accessibility.md): the caption is the link's text, so the name
  // says all of it in order, with commas where the caption has its dots
  const name = $derived([loc.name, ...details].join(', '))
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
  /** addresses of pictures that did not load: the full one shows in place of a small one */
  let failed = $state.raw<string[]>([])
  const pageHeight = $derived(template ? (template.pages[0]?.height ?? template.height) : 0)
  /** how far (page px) the hover scroll goes: the page below the first screen the card shows */
  const scrollBy = $derived(
    website && template ? Math.max(0, pageHeight - template.width / ratio) : 0,
  )
  const scrollTime = $derived(Math.min(MAX_SCROLL, scrollBy / SCROLL_SPEED))
  /** a mobile app card cycles through its first screens on hover or keyboard focus */
  const screens = $derived(
    meta.category === 'mobile-app' && template ? Math.min(MAX_SCREENS, template.pages.length) : 1,
  )
  /** the screens drawn: page 1 until the first hover or focus */
  let drawn = $state(1)
  let hovered = $state(false)
  let focused = $state(false)
  /** the screen shown, from 0 */
  let screen = $state(0)
  const cycling = $derived(drawn > 1 && (hovered || focused))
  $effect(() => {
    if (!cycling) {
      screen = 0
      return
    }
    const count = drawn
    const timer = setInterval(() => (screen = (screen + 1) % count), SCREEN_TIME)
    return () => clearInterval(timer)
  })
  /** the first hover or focus draws the other screens, once their fonts are in */
  function startCycle() {
    if (drawn > 1 || screens < 2 || !template || reducedMotion()) return
    const count = screens
    void ensureDocumentFonts({ pages: template.pages.slice(1, count) })
      .catch(() => undefined)
      .then(() => (drawn = count))
  }
  /** a press focuses the card too; only keyboard focus cycles */
  let pressed = false

  /** a video template's poster and hover clip (docs/spec/shell.md, Video cards) */
  const motion = $derived(library.motion?.(meta))
  /** the poster did not load (not produced yet): the live render, as for other cards */
  let posterFailed = $state(false)
  const poster = $derived(motion && !posterFailed ? motion.poster : undefined)
  /** the clip's element: made on the first hover or focus, dropped once it has faded out */
  let clip = $state(false)
  let clipFailed = false
  let video = $state<HTMLVideoElement>()
  /** the clip shows over the poster once it plays */
  let playing = $state(false)
  let clipTimer: ReturnType<typeof setTimeout> | undefined
  function playClip() {
    if (!poster || clipFailed || motionLevel() !== 'full') return
    clearTimeout(clipTimer)
    if (!clip) clip = true
    else if (video) {
      video.currentTime = 0
      void video.play()?.catch(() => undefined)
    }
  }
  function stopClip() {
    if (!clip) return
    playing = false
    video?.pause()
    // drop the element (and its download) after the fade
    clipTimer = setTimeout(() => (clip = false), 300)
  }
  $effect(() => () => {
    clearTimeout(clipTimer)
    // a card that left the page gives up its turn (nextTurn)
    near = false
  })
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
    // an entry another editor opens shows its picture (TemplateMeta.thumb), never a render
    if (meta.thumb || poster || (template && PageThumbnail)) return
    // Start the JSON request before loading the renderer; offscreen cards need neither.
    const content = ensureLoaded().then(async (tpl) => {
      await ensureDocumentFonts({ pages: tpl.pages.slice(0, 1) })
      // the files now, not when the card is drawn: each file that arrives lays out all text in a
      // web font again, the whole of Home, so a row's files had better come together. Chinese,
      // Japanese and Korean fonts have too many files for that.
      const pages = tpl.pages.slice(0, 1).map((page) => pageAbove(page, tpl.height))
      if (CJK_RE.test(JSON.stringify(pages))) return
      void import('../keep/measure')
        .then(({ loadTextFonts }) => loadTextFonts(pages))
        .catch(() => undefined)
    })
    void Promise.all([content, import('../components/canvas/PageThumbnail.svelte')])
      .then(async ([, renderer]) => {
        await nextTurn(() => near)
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
      if (e.pointerType === 'mouse') playClip()
      if (e.pointerType !== 'mouse' || reducedMotion()) return
      if (scrollBy > 0) full = true
      hovered = true
      startCycle()
    }}
    onpointerleave={() => {
      hovered = false
      if (!focused) stopClip()
    }}
    onpointerdown={() => (pressed = true)}
    onpointerup={() => (pressed = false)}
    onfocusin={() => {
      if (pressed) return
      playClip()
      if (reducedMotion()) return
      focused = true
      startCycle()
    }}
    onfocusout={() => {
      focused = false
      if (!hovered) stopClip()
    }}
    aria-label={name}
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
    class="template-card"
    class:sized={!!height}
    style:max-width={!height && shape && shape.ratio < 1
      ? `${MAX_HEIGHT * shape.ratio}px`
      : undefined}
    style:margin-inline={!height && shape && shape.ratio < 1 ? 'auto' : undefined}
    title="{loc.name} — {category}"
  >
    <div
      data-card-frame
      data-ratio={ratio}
      class="card-frame"
      class:full={!height}
      style:aspect-ratio={height ? `${ratio}` : (shape?.css ?? `${meta.width} / ${meta.height}`)}
      style:height={height ? `${height}px` : undefined}
      style:max-height={height ? undefined : `${MAX_HEIGHT}px`}
      style:--card-scroll={scrollBy > 0
        ? `${((-100 * scrollBy) / pageHeight).toFixed(3)}%`
        : undefined}
      style:--card-scroll-time={scrollBy > 0 ? `${+scrollTime.toFixed(2)}s` : undefined}
      data-card-full={full || undefined}
      data-card-page={screen + 1}
      data-card-pages={drawn}
    >
      {#if meta.thumb}
        <img
          src={meta.thumb}
          alt=""
          loading="lazy"
          decoding="async"
          draggable="false"
          data-card-thumb
          class="card-thumb"
        />
      {:else if poster && near}
        <img
          src={poster}
          alt=""
          loading="lazy"
          decoding="async"
          draggable="false"
          data-card-poster
          class="card-motion"
          onerror={() => {
            posterFailed = true
            loadOnSight()
          }}
        />
        {#if clip}
          <video
            bind:this={video}
            src={motion!.clip}
            muted
            loop
            playsinline
            autoplay
            preload="auto"
            aria-hidden="true"
            data-card-clip
            class="card-motion card-clip"
            class:shown={playing}
            onplaying={() => (playing = true)}
            onerror={() => {
              clipFailed = true
              clip = false
              playing = false
            }}
          ></video>
        {/if}
      {:else if template && near && PageThumbnail}
        {@const firstPage = library.cardPage?.(template.pages[0], failed) ?? template.pages[0]}
        <!-- fill the card box with a scaled live render of page 1; inert: a picture of the
             template, not text of the card (accessibility.md, Home targets and contrast) -->
        <div
          bind:contentRect={bounds}
          class="live"
          inert
          onerrorcapture={(e) => (failed = [...failed, (e.target as HTMLImageElement).src])}
        >
          {#if width > 0}
            <div class="card-scroll">
              <PageThumbnail
                page={firstPage}
                width={template.width}
                height={full ? pageHeight : template.height}
                targetWidth={width}
              />
            </div>
            <!-- a mobile app's other screens, over page 1, crossfading in turn -->
            {#each template.pages.slice(1, drawn) as page, i (page.id)}
              <div class="card-screen" class:shown={screen === i + 1}>
                <PageThumbnail
                  {page}
                  width={template.width}
                  height={page.height ?? template.height}
                  targetWidth={width}
                />
              </div>
            {/each}
          {/if}
        </div>
        {#if cycling}
          <div class="card-dots" aria-hidden="true" data-card-dots>
            {#each { length: drawn } as _, i (i)}
              <span class="dot" class:current={screen === i}></span>
            {/each}
          </div>
        {/if}
      {:else}
        <!-- template data: its own palette, not a chrome color -->
        <div
          class="swatch"
          style:background="linear-gradient(135deg, {meta.palette[0] ?? '#eee'}, {meta.palette[1] ??
            meta.palette[0] ??
            '#ddd'})"
        ></div>
      {/if}
    </div>
    <div
      data-card-caption
      class="card-caption"
      style:max-width={height ? `${Math.round(height * ratio)}px` : undefined}
    >
      <div class="card-name">{loc.name}</div>
      <div data-card-meta class="card-meta" title={details.join(separator)}>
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
  .template-card {
    display: block;
    min-width: 0;
    cursor: pointer;
    width: 100%;
    text-align: start;
  }

  .template-card:focus-visible {
    outline-style: none;
  }

  .template-card.sized {
    width: max-content;
  }

  .card-frame {
    position: relative;
    overflow: hidden;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    background-color: var(--color-ink-50);
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
    transition-property: all;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 200ms;
  }

  .card-frame.full {
    width: 100%;
  }

  .template-card:focus-visible .card-frame {
    box-shadow:
      0 0 0 2px var(--color-brand-500),
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }

  @media (hover: hover) {
    .template-card:hover .card-frame {
      box-shadow:
        0 10px 15px -3px var(--ab-black-10),
        0 4px 6px -4px var(--ab-black-10);
      translate: 0 -0.125rem;
    }

    .template-card:hover:focus-visible .card-frame {
      box-shadow:
        0 0 0 2px var(--color-brand-500),
        0 10px 15px -3px var(--ab-black-10),
        0 4px 6px -4px var(--ab-black-10);
    }
  }

  .card-thumb {
    height: 100%;
    width: 100%;
    object-fit: contain;
  }

  /* a video card's poster and clip fill the box like a live render: the top, cropped */
  .card-motion {
    height: 100%;
    width: 100%;
    object-fit: cover;
    object-position: top;
  }

  .card-clip {
    position: absolute;
    inset: 0;
    opacity: 0;
    transition: opacity 0.3s ease;
  }

  .card-clip.shown {
    opacity: 1;
  }

  .live {
    position: relative;
    height: 100%;
    width: 100%;
  }

  .card-dots {
    pointer-events: none;
    position: absolute;
    bottom: 0.5rem;
    left: 50%;
    display: flex;
    translate: -50% 0;
    gap: 0.25rem;
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-ink-900) 50%, transparent);
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
  }

  .dot {
    height: 0.375rem;
    width: 0.375rem;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-surface);
    transition-property: opacity;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    opacity: 40%;
    transition-duration: 300ms;
  }

  .dot.current {
    opacity: 100%;
  }

  .swatch {
    height: 100%;
    width: 100%;
  }

  .card-caption {
    margin-top: 0.375rem;
    padding-inline: 0.125rem;
  }

  .card-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    line-height: 1rem;
    font-weight: 500;
    color: var(--color-ink-800);
  }

  .card-meta {
    margin-top: 0.125rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    line-height: 1rem;
    color: var(--color-ink-500);
  }

  /* the frame takes the card's presses itself: its placeholder gives way to the thumbnail
     while a press may be down, and a click whose pressed node left the page never fires
     (docs/spec/shell.md, Home › Templates › Cards) */
  [data-card-frame] > :global(*) {
    pointer-events: none;
  }
  /* a website card's hover scroll (docs/spec/shell.md, Card shapes): back to the top quickly */
  .card-scroll {
    transition: transform 0.6s ease-out;
  }
  /* a mobile app card's screens: the incoming one fades in over the outgoing one */
  .card-screen {
    position: absolute;
    inset: 0 auto auto 0;
    opacity: 0;
    transition: opacity 0.3s ease 0.3s;
  }
  .card-screen.shown {
    opacity: 1;
    transition-delay: 0s;
  }
  @media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) {
    a:hover .card-scroll {
      transform: translateY(var(--card-scroll, 0));
      transition: transform var(--card-scroll-time, 0s) ease-in-out;
      will-change: transform;
    }
  }
</style>
