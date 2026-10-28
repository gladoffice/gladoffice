<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { X } from 'lucide'
  import { htmlLang } from '@gladoffice/i18n'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import { resolveKind } from '../../export/html/kind'
  import type { PresentedExport } from '../../export/html/present'
  import { safeLinkUrl } from '../../utils/links'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Present for websites and apps (docs/spec/editors.md, Website & App design › Present):
   * the HTML export full screen, in a sandboxed frame that loads nothing. The frame page
   * (`web-present.html`, beside the editor) receives each page and writes it; it tells
   * us about links and Esc. An app shows phone-sized, centred and scaled to fit.
   */

  const FRAME = new URL('web-present.html', document.baseURI).href
  /** the room an app keeps around its phone frame, on each side (px) */
  const MARGIN = 24

  const doc = untrack(() => editor.doc)
  const app = resolveKind(doc) === 'app'
  /** the page the editor is on, where the show starts */
  const start = untrack(() => editor.pageIndex)

  let site = $state.raw<PresentedExport | null>(null)
  /** the export file on show, and the element it opens at (an in-page link's target) */
  let file = $state('')
  /** the element a link opened the page at (docs/spec/motion.md, 9.11, In-page links) */
  let anchor = ''
  /** the query of the link that opened it: an app screen's arrival (docs/spec/motion.md, 9.12) */
  let query = ''
  /** puts the query on the page (present.ts `arriving`, loaded with the export) */
  let arrive = (html: string, _query: string) => html
  /** each page opened gets a fresh frame, as a browser loads a fresh document */
  let visit = $state(0)
  let frame = $state<HTMLIFrameElement>()
  let root: HTMLElement
  let size = $state({ w: window.innerWidth, h: window.innerHeight })
  const scale = $derived(
    Math.max(0.1, Math.min((size.w - 2 * MARGIN) / doc.width, (size.h - 2 * MARGIN) / doc.height)),
  )

  const exit = () => {
    // once: leaving full screen after the page's own Esc comes back here
    if (!ui.presenting) return
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    // the editor shows the page last shown, as PowerPoint's slide show does
    const shownAt = site?.pages.indexOf(file) ?? -1
    if (shownAt >= 0 && shownAt !== editor.pageIndex) editor.setPageIndex(shownAt)
    ui.presenting = false
    ui.reading = false
    ui.rehearse = false
    ui.customShow = null
  }

  /** a link in the page: another page of the export opens here, a web link in a new tab */
  const follow = (href: string) => {
    const target = href.split(/[?#]/)[0]!
    if (site?.pages.includes(target)) {
      file = target
      anchor = href.split('#')[1] ?? ''
      query = /\?([^#]*)/.exec(href)?.[1] ?? ''
      visit += 1
      return
    }
    const safe = safeLinkUrl(href)
    if (safe) window.open(safe, '_blank', 'noopener')
  }

  // the export is built once, after the backdrop has painted
  $effect(() => {
    let cancelled = false
    void (async () => {
      try {
        await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)))
        const { buildPresentedExport, arriving } = await import('../../export/html/present')
        arrive = arriving
        const scheme = await editor.loadScheme().catch(() => null)
        const built = await buildPresentedExport(
          doc,
          app ? 'app' : 'site',
          htmlLang(locale.current),
          scheme,
        )
        if (cancelled) return
        file = built.pages[start] ?? built.pages[0] ?? ''
        site = built
      } catch (err) {
        if (cancelled) return
        toast(
          t('Export failed: {error}', {
            error: err instanceof Error ? err.message : String(err),
          }),
        )
        exit()
      }
    })()
    return () => {
      cancelled = true
    }
  })

  $effect(() => {
    root.requestFullscreen?.().catch(() => undefined)
    const onMessage = (e: MessageEvent) => {
      if (!frame || !site || e.source !== frame.contentWindow) return
      const data = e.data as { type?: unknown; href?: unknown } | null
      if (data?.type === 'gladoffice-present-ready') {
        frame.contentWindow?.postMessage(
          {
            type: 'gladoffice-present-page',
            html: arrive(site.page(file, anchor) ?? '', query),
            // big clips and pictures as blobs, which the frame names by blob URLs of its own
            ...(site.files?.size ? { files: site.files } : {}),
          },
          '*',
        )
        // the keyboard scrolls the page from the start
        frame.focus()
      } else if (data?.type === 'gladoffice-present-link' && typeof data.href === 'string')
        follow(data.href)
      else if (data?.type === 'gladoffice-present-escape') exit()
    }
    // Esc on our own button; the page sends its own
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      exit()
    }
    // leaving full screen with the browser's own Esc ends the show, as Esc does
    const onFs = () => {
      if (!document.fullscreenElement) exit()
    }
    const onResize = () => (size = { w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('message', onMessage)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onResize)
    document.addEventListener('fullscreenchange', onFs)
    return () => {
      window.removeEventListener('message', onMessage)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('fullscreenchange', onFs)
    }
  })
</script>

{#snippet page(style: string)}
  {#key visit}
    <iframe
      bind:this={frame}
      src={FRAME}
      title={doc.name}
      sandbox="allow-scripts"
      allowfullscreen
      referrerpolicy="no-referrer"
      data-web-present-frame={file}
      class="absolute left-0 top-0 border-0"
      {style}
    ></iframe>
  {/key}
{/snippet}

<div
  bind:this={root}
  data-web-present={app ? 'app' : 'site'}
  class="fixed inset-0 z-[120] overflow-hidden {app ? 'bg-ink-100' : 'bg-ink-50'}"
>
  {#if site}
    {#if app}
      <!-- the prototype: a phone the document's size, scaled to fit, centred -->
      <div class="flex h-full w-full items-center justify-center">
        <div
          data-web-present-phone
          class="relative shrink-0 overflow-hidden rounded-3xl shadow-2xl ring-1 ring-ink-200"
          style:width="{doc.width * scale}px"
          style:height="{doc.height * scale}px"
        >
          {@render page(
            `width: ${doc.width}px; height: ${doc.height}px; transform: scale(${scale}); transform-origin: 0 0`,
          )}
        </div>
      </div>
    {:else}
      {@render page('width: 100%; height: 100%')}
    {/if}
  {:else}
    <!-- building: the spinner shows once it has taken 200 ms (editor.css) -->
    <div
      data-web-present-wait
      role="status"
      aria-label={t('Opening…')}
      class="artboard-wait absolute inset-0 flex items-center justify-center"
    >
      <div
        class="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 border-t-brand-600"
      ></div>
    </div>
  {/if}

  <button
    type="button"
    data-web-present-exit
    aria-label={t('Exit presentation')}
    title={t('Exit presentation (Esc)')}
    onclick={exit}
    class="absolute bottom-4 right-6 flex h-9 w-9 items-center justify-center rounded-full bg-scrim/75 text-on-scrim opacity-70 shadow-lg backdrop-blur transition-opacity hover:opacity-100 focus-visible:opacity-100"
  >
    <Icon icon={X} size={16} />
  </button>
</div>
