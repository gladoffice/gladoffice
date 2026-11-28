<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { contentUrl } from '@gladoffice/ui/content-frame'
  import { untrack } from 'svelte'
  import { Maximize2, Minimize2, Moon, Sun, X } from 'lucide'
  import { htmlLang } from '@gladoffice/i18n'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import { resolveKind } from '../../export/html/kind'
  import type { PresentedExport } from '../../export/html/present'
  import { safeLinkUrl } from '../../utils/links'
  import { toast } from '../overlays.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ui } from '../uiState.svelte'

  /**
   * Present for websites and apps (docs/spec/editors.md, Website & App design › Present):
   * the HTML export full screen, in a sandboxed frame that loads nothing. The frame page
   * (the content origin's `present` page; docs/spec/architecture.md, Outside content)
   * receives each page and writes it; it tells
   * us about links and Esc. An app shows phone-sized, centred and scaled to fit.
   * A website's controls (owner decision, 2026-11-09): its light and dark look, when it
   * has both; full screen or a resizable window; exit.
   */

  const FRAME = contentUrl('present')
  /** the room an app keeps around its phone frame, on each side (px) */
  const MARGIN = 24
  /** the room the controls row keeps below the window (px) */
  const BAND = 72
  /** the window's smallest width and height, and the window width it needs to be offered */
  const MIN_WINDOW = 320
  const MIN_FOR_WINDOW = 640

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
  /** the frame's page is complete and shows (editors/website-app.md, Reveal); until then the wait */
  let shown = $state(false)
  let frame = $state<HTMLIFrameElement>()
  let root: HTMLElement
  let size = $state({ w: window.innerWidth, h: window.innerHeight })
  /** the website has a light and a dark look */
  let looks = $state(false)
  /** the look chosen here or by the page's own toggle; null: the system's, as the frame sees it */
  let theme = $state<'light' | 'dark' | null>(null)
  let systemDark = $state(window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false)
  const dark = $derived(theme ? theme === 'dark' : systemDark)
  /** full screen, or the site in a resizable window */
  let mode = $state<'full' | 'window'>('full')
  const canWindow = $derived(!app && size.w >= MIN_FOR_WINDOW)
  const windowed = $derived(mode === 'window' && canWindow)
  let wanted = $state({ w: 1280, h: 800 })
  const maxW = $derived(Math.max(MIN_WINDOW, size.w - 2 * MARGIN))
  const maxH = $derived(Math.max(MIN_WINDOW, size.h - MARGIN - BAND))
  const clamp = (v: number, max: number) => Math.round(Math.min(max, Math.max(MIN_WINDOW, v)))
  const boxW = $derived(clamp(wanted.w, maxW))
  const boxH = $derived(clamp(wanted.h, maxH))
  const setW = (v: number) => (wanted = { w: clamp(v, maxW), h: boxH })
  const setH = (v: number) => (wanted = { w: boxW, h: clamp(v, maxH) })
  let dragging = $state<'width' | 'height' | 'corner' | null>(null)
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

  const toggleTheme = () => {
    theme = dark ? 'light' : 'dark'
    frame?.contentWindow?.postMessage({ type: 'gladoffice-present-theme', theme }, '*')
  }

  const toggleMode = () => {
    if (mode === 'full') {
      // set first: leaving the browser's full screen here does not end Present
      mode = 'window'
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined)
    } else {
      mode = 'full'
      root.requestFullscreen?.().catch(() => undefined)
    }
  }

  /** an edge or the corner: the window stays centred, so the size changes by twice the travel */
  const drag = (axis: 'width' | 'height' | 'corner') => (e: PointerEvent) => {
    e.preventDefault()
    const node = e.currentTarget as HTMLElement
    node.setPointerCapture?.(e.pointerId)
    dragging = axis
    const [x0, y0, w0, h0] = [e.clientX, e.clientY, boxW, boxH]
    const move = (ev: PointerEvent) => {
      if (axis !== 'height') setW(w0 + (ev.clientX - x0) * 2)
      if (axis !== 'width') setH(h0 + (ev.clientY - y0) * 2)
    }
    const up = () => {
      dragging = null
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerup', up)
      node.removeEventListener('pointercancel', up)
    }
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerup', up)
    node.addEventListener('pointercancel', up)
  }

  /** a slider's keys: arrows step 10 px (Shift: 100), Home and End the limits */
  const keys =
    (value: () => number, set: (v: number) => void, max: () => number) => (e: KeyboardEvent) => {
      const step = e.shiftKey ? 100 : 10
      const next =
        e.key === 'ArrowLeft' || e.key === 'ArrowDown'
          ? value() - step
          : e.key === 'ArrowRight' || e.key === 'ArrowUp'
            ? value() + step
            : e.key === 'Home'
              ? MIN_WINDOW
              : e.key === 'End'
                ? max()
                : undefined
      if (next === undefined) return
      e.preventDefault()
      e.stopPropagation()
      set(next)
    }

  /** a link in the page: another page of the export opens here, a web link in a new tab */
  const follow = (href: string) => {
    const target = href.split(/[?#]/)[0]!
    if (site?.pages.includes(target)) {
      file = target
      anchor = href.split('#')[1] ?? ''
      query = /\?([^#]*)/.exec(href)?.[1] ?? ''
      shown = false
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
        looks = !app && !!scheme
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
      if (!frame || !site || e.source !== frame.contentWindow || e.origin !== 'null') return
      const data = e.data as {
        type?: unknown
        href?: unknown
        dark?: unknown
        theme?: unknown
      } | null
      if (data?.type === 'gladoffice-present-ready') {
        // the system's scheme as the page sees it
        if (typeof data.dark === 'boolean') systemDark = data.dark
        frame.contentWindow?.postMessage(
          {
            type: 'gladoffice-present-page',
            html: arrive(site.page(file, anchor) ?? '', query),
            // big clips and pictures as blobs, which the frame names by blob URLs of its own
            ...(site.files?.size ? { files: site.files } : {}),
            // the look chosen, on every page
            ...(looks && theme ? { theme } : {}),
          },
          '*',
        )
        // the keyboard scrolls the page from the start
        frame.focus()
      } else if (data?.type === 'gladoffice-present-shown') shown = true
      else if (data?.type === 'gladoffice-present-link' && typeof data.href === 'string')
        follow(data.href)
      else if (data?.type === 'gladoffice-present-escape') exit()
      // the page's own toggle switched its look
      else if (
        data?.type === 'gladoffice-present-theme' &&
        (data.theme === 'light' || data.theme === 'dark')
      )
        theme = data.theme
    }
    // Esc on our own button; the page sends its own
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      exit()
    }
    // leaving full screen with the browser's own Esc ends the show, as Esc does; the
    // window button leaves it without leaving
    const onFs = () => {
      if (!document.fullscreenElement && mode === 'full') exit()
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
      data-web-present-shown={shown}
      class="page-frame"
      class:page-waiting={!shown}
      {style}
    ></iframe>
  {/key}
{/snippet}

<div bind:this={root} data-web-present={app ? 'app' : 'site'} class="web-present" class:app>
  {#if site}
    {#if app}
      <!-- the prototype: a phone the document's size, scaled to fit, centred -->
      <div class="phone-stage">
        <div
          data-web-present-phone
          class="web-present-phone"
          style:width="{doc.width * scale}px"
          style:height="{doc.height * scale}px"
        >
          {@render page(
            `width: ${doc.width}px; height: ${doc.height}px; transform: scale(${scale}); transform-origin: 0 0`,
          )}
        </div>
      </div>
    {:else}
      <!-- full screen, or a window centred above the controls with its edges to drag -->
      <div
        data-web-present-box
        class="web-present-box"
        class:artboard-present-window={windowed}
        style={windowed
          ? `left: ${(size.w - boxW) / 2}px; top: ${MARGIN + (maxH - boxH) / 2}px; width: ${boxW}px; height: ${boxH}px`
          : 'left: 0; top: 0; width: 100%; height: 100%'}
      >
        {@render page('width: 100%; height: 100%')}
        {#if windowed}
          <div
            role="slider"
            tabindex="0"
            aria-label={t('Website width')}
            aria-orientation="horizontal"
            aria-valuemin={MIN_WINDOW}
            aria-valuemax={maxW}
            aria-valuenow={boxW}
            aria-valuetext={t('{width} px', { width: boxW })}
            title={t('Drag to change the width')}
            data-web-present-width
            class="artboard-present-edge artboard-present-edge-x"
            class:dragging={dragging === 'width'}
            style:cursor="ew-resize"
            onpointerdown={drag('width')}
            onkeydown={keys(
              () => boxW,
              setW,
              () => maxW,
            )}
          ></div>
          <div
            role="slider"
            tabindex="0"
            aria-label={t('Website height')}
            aria-orientation="vertical"
            aria-valuemin={MIN_WINDOW}
            aria-valuemax={maxH}
            aria-valuenow={boxH}
            aria-valuetext={t('{width} px', { width: boxH })}
            title={t('Drag to change the height')}
            data-web-present-height
            class="artboard-present-edge artboard-present-edge-y"
            class:dragging={dragging === 'height'}
            style:cursor="ns-resize"
            onpointerdown={drag('height')}
            onkeydown={keys(
              () => boxH,
              setH,
              () => maxH,
            )}
          ></div>
          <!-- the corner is the pointer's: the two sliders cover the keyboard -->
          <div
            aria-hidden="true"
            title={t('Drag to change the size')}
            data-web-present-corner
            class="artboard-present-edge artboard-present-corner"
            class:dragging={dragging === 'corner'}
            style:cursor="nwse-resize"
            onpointerdown={drag('corner')}
          ></div>
        {/if}
      </div>
    {/if}
  {/if}
  {#if !site || !shown}
    <!-- building, then the page completing: the spinner shows once it has taken 200 ms (editor.css) -->
    <div
      data-web-present-wait
      role="status"
      aria-label={t('Opening…')}
      class="artboard-wait wait-box"
    >
      <div class="wait-spinner"></div>
    </div>
  {/if}

  <!-- the controls, always shown: [light/dark] [full screen/window] [exit] -->
  <div data-web-present-controls class="web-present-controls">
    {#if windowed}
      <span data-web-present-size dir="ltr" class="web-present-size"
        >{t('{width} × {height}', { width: boxW, height: boxH })}</span
      >
    {/if}
    {#if site && looks}
      <button
        type="button"
        data-web-present-theme={dark ? 'dark' : 'light'}
        aria-label={t('Switch between light and dark')}
        title={t('Switch between light and dark')}
        onclick={toggleTheme}
        class="control"
      >
        <Icon icon={dark ? Sun : Moon} size={16} />
      </button>
    {/if}
    {#if site && canWindow}
      <button
        type="button"
        data-web-present-mode={windowed ? 'window' : 'full'}
        aria-label={windowed ? t('Show full screen') : t('Show in a window')}
        title={windowed ? t('Show full screen') : t('Show in a window')}
        onclick={toggleMode}
        class="control"
      >
        <Icon icon={windowed ? Maximize2 : Minimize2} size={16} />
      </button>
    {/if}
    <button
      type="button"
      data-web-present-exit
      aria-label={t('Exit presentation')}
      title={t('Exit presentation (Esc)')}
      onclick={exit}
      class="control"
    >
      <Icon icon={X} size={16} />
    </button>
  </div>
</div>

<style>
  .page-frame {
    position: absolute;
    top: 0;
    left: 0;
    border-style: solid;
    border-width: 0;
  }

  /* laid out and drawn, not yet seen: the page shows complete, at once */
  .page-waiting {
    opacity: 0;
  }

  .web-present {
    position: fixed;
    inset: 0;
    z-index: 120;
    overflow: hidden;
    background-color: var(--color-ink-50);
  }

  .app {
    background-color: var(--color-ink-100);
  }

  .phone-stage {
    display: flex;
    height: 100%;
    width: 100%;
    align-items: center;
    justify-content: center;
  }

  .web-present-phone {
    position: relative;
    flex-shrink: 0;
    overflow: hidden;
    border-radius: 1.5rem;
    box-shadow:
      0 0 0 1px var(--color-ink-200),
      0 25px 50px -12px var(--ab-black-25);
  }

  .web-present-box {
    position: absolute;
  }

  .wait-box {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .wait-spinner {
    height: 2rem;
    width: 2rem;
    animation: ab-spin 1s linear infinite;
    border-radius: calc(infinity * 1px);
    border-style: solid;
    border-width: 2px;
    border-color: var(--color-ink-200);
    border-top-color: var(--color-brand-600);
  }

  .web-present-controls {
    position: absolute;
    inset-inline-end: 1.5rem;
    bottom: 1rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .web-present-size {
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-scrim) 75%, transparent);
    padding-inline: 0.75rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-on-scrim);
    font-variant-numeric: tabular-nums;
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
  }

  .control {
    display: flex;
    height: 2.25rem;
    width: 2.25rem;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-scrim) 75%, transparent);
    color: var(--color-on-scrim);
    opacity: 70%;
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
    transition-property: opacity;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .control:focus-visible {
    opacity: 100%;
    box-shadow:
      0 0 0 2px var(--color-brand-500),
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
    outline-style: none;
  }

  @media (hover: hover) {
    .control:hover {
      opacity: 100%;
    }
  }

  .artboard-present-window {
    outline: 2px solid var(--color-ink-300);
    box-shadow: 0 12px 40px -12px color-mix(in srgb, var(--ab-shadow) 45%, transparent);
  }
  .artboard-present-edge {
    position: absolute;
    touch-action: none;
  }
  /* the grip: a pill on the edge, brand-coloured under the pointer, dragged or focused */
  .artboard-present-edge::before {
    content: '';
    position: absolute;
    border-radius: 4px;
    background: var(--color-ink-300);
  }
  .artboard-present-edge:hover::before,
  .artboard-present-edge.dragging::before,
  .artboard-present-edge:focus-visible::before {
    background: var(--color-brand-500);
  }
  .artboard-present-edge:focus-visible {
    outline: 2px solid var(--color-brand-500);
    outline-offset: 2px;
  }
  .artboard-present-edge-x {
    left: 100%;
    top: 0;
    width: 16px;
    height: 100%;
  }
  .artboard-present-edge-x::before {
    left: 4px;
    top: 0;
    width: 6px;
    height: 100%;
  }
  .artboard-present-edge-y {
    left: 0;
    top: 100%;
    width: 100%;
    height: 16px;
  }
  .artboard-present-edge-y::before {
    left: 0;
    top: 4px;
    width: 100%;
    height: 6px;
  }
  .artboard-present-corner {
    left: 100%;
    top: 100%;
    width: 16px;
    height: 16px;
  }
  .artboard-present-corner::before {
    left: 4px;
    top: 4px;
    width: 6px;
    height: 6px;
  }
</style>
