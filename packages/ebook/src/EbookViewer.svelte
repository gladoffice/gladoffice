<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The e-book reader (docs/spec/viewers.md, E-book): the book in foliate-js's view,
   * paginated or scrolled; pages turned by buttons, arrow keys, Page Up and Down and
   * swipes; a progress slider with the chapter's name; a side panel with Contents,
   * Bookmarks and Notes; highlights with notes; and the appearance. The position,
   * bookmarks and notes are kept per book (reader-state.ts).
   */
  import { onMount, untrack } from 'svelte'
  import { whileFront, type FrontSignal } from '@gladoffice/platform/front'
  import { isComposing } from '@gladoffice/ui/composing'
  import { tabListKeydown } from '@gladoffice/ui/tab-keys'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import type { FoliateBook, FoliateTocItem } from './foliate'
  import { listenersRun, relayLinks, type LinkRelay } from './frame-relay'
  import { en, text, uiLang, type Key, type Strings } from './i18n'
  import {
    loadAppearance,
    loadBook,
    saveAppearance,
    saveBook,
    type Appearance,
    type BookState,
    type Note,
    type PageColors,
  } from './reader-state'
  import './vendor/foliate-js/view.js'
  import { Overlayer } from './vendor/foliate-js/overlayer.js'

  let {
    book,
    stateKey,
    lang,
    strings = en,
    front,
  }: {
    book: FoliateBook
    /** where the book's position and notes are kept */
    stateKey: string
    lang: string
    strings?: Strings
    /** the tab is in front; behind, the page poll rests (docs/spec/shell.md) */
    front?: FrontSignal
  } = $props()

  const t = (key: Key, params?: Record<string, string | number>) =>
    text(strings, uiLang(lang), key, params)

  interface FoliateView extends HTMLElement {
    open(book: FoliateBook): Promise<void>
    init(options: { lastLocation?: string; showTextStart?: boolean }): Promise<void>
    close(): void
    goTo(target: string | number): Promise<void>
    goToFraction(fraction: number): Promise<void>
    goLeft(): Promise<void>
    goRight(): Promise<void>
    prev(): Promise<void>
    next(): Promise<void>
    getCFI(index: number, range: Range): string
    addAnnotation(annotation: { value: string }, remove?: boolean): Promise<void>
    deleteAnnotation(annotation: { value: string }): Promise<void>
    renderer: HTMLElement & { setStyles?(css: string): void }
    book?: FoliateBook
  }

  // page colours are document content: fixed values, never chrome tokens
  const PAGES = {
    light: { background: '#ffffff', color: '#1f1f1f', scheme: 'light' },
    sepia: { background: '#f4ecd8', color: '#5b4636', scheme: 'light' },
    night: { background: '#1c1c1e', color: '#d6d6d6', scheme: 'dark' },
  } as const
  const HIGHLIGHT = '#f2d14a'
  const SPACINGS = [1.2, 1.5, 1.8, 2.1]

  let host: HTMLDivElement
  let shell: HTMLDivElement
  let view = $state<FoliateView | null>(null)
  let saved = $state<BookState>(loadBook(untrack(() => stateKey)))
  let appearance = $state<Appearance>(loadAppearance())
  let dark = $state(false)
  let fraction = $state(0)
  let chapter = $state('')
  let chapterHref = $state('')
  let cfi = $state('')
  let panel = $state<'contents' | 'bookmarks' | 'notes' | null>(null)
  // the side panel's id, for its button's aria-controls (one viewer can show twice)
  const panelId = $props.id()
  let appearanceOpen = $state(false)
  let selection = $state<{ index: number; range: Range; text: string } | null>(null)
  let editing = $state<string | null>(null)
  const fixed = untrack(() => book.rendition?.layout === 'pre-paginated')

  const pages = $derived(
    PAGES[appearance.pages === 'auto' ? (dark ? 'night' : 'light') : appearance.pages],
  )
  const bookmarked = $derived(saved.bookmarks.some((b) => b.cfi === cfi))

  function keep() {
    saveBook(stateKey, $state.snapshot(saved))
  }

  function bookCss() {
    return (
      `html{color-scheme:${pages.scheme}}` +
      `html,body{background:${pages.background}!important;color:${pages.color}!important}` +
      (fixed
        ? ''
        : `html{font-size:${appearance.fontSize}%!important}` +
          `p,li,blockquote,dd,div{line-height:${appearance.lineHeight}!important}` +
          `a:link,a:visited{color:inherit}`)
    )
  }

  $effect(() => {
    const css = bookCss()
    const current = view
    if (!current) return
    current.renderer.setStyles?.(css)
    if (!fixed) current.renderer.setAttribute('flow', appearance.flow)
  })

  function setAppearance(next: Partial<Appearance>) {
    appearance = { ...appearance, ...next }
    saveAppearance($state.snapshot(appearance))
  }

  function onKey(event: KeyboardEvent) {
    // the panel's tab list took the arrow keys
    if (!view || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
    // Escape closes the side panel and the appearance: on a phone they lie over the page
    if (event.key === 'Escape' && !isComposing(event) && (panel || appearanceOpen)) {
      event.preventDefault()
      // back to the button that opened it, whose arrow keys turn the pages too
      const opener = shell.querySelector<HTMLElement>('.eb-bar [aria-expanded="true"]')
      panel = null
      appearanceOpen = false
      opener?.focus()
      return
    }
    const target = event.target as HTMLElement | null
    // a field keeps its keys, the shared Select's trigger and open list too
    if (target?.closest?.('input, textarea, select, [role="combobox"], [role="listbox"]')) return
    const way = (
      { ArrowLeft: 'goLeft', ArrowRight: 'goRight', PageUp: 'prev', PageDown: 'next' } as const
    )[event.key]
    if (!way) return
    event.preventDefault()
    turn(way, event.repeat)
  }

  let turning = 0
  let turns = Promise.resolve()
  /**
   * Turns a page once the turns before it are done: the paginator ignores a turn while one runs,
   * which takes 100 ms and the loading of the next chapter. A held key (`repeat`) adds none.
   */
  function turn(way: 'goLeft' | 'goRight' | 'prev' | 'next', repeat = false) {
    if (repeat && turning) return
    turning += 1
    const go = async () => {
      try {
        await view?.[way]()
      } finally {
        turning -= 1
      }
    }
    turns = turns.then(go, go)
  }

  function readSelection(doc: Document, index: number) {
    const sel = doc.getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) {
      selection = null
      return
    }
    const range = sel.getRangeAt(0)
    const words = range.toString().trim()
    selection = words ? { index, range, text: words } : null
  }

  async function addHighlight(withNote: boolean) {
    if (!view || !selection) return
    const value = view.getCFI(selection.index, selection.range)
    const note: Note = { cfi: value, text: selection.text.slice(0, 500), color: 'yellow' }
    saved.notes = [...saved.notes.filter((n) => n.cfi !== value), note]
    keep()
    selection.range.startContainer.ownerDocument?.getSelection()?.removeAllRanges()
    selection = null
    await view.addAnnotation({ value })
    if (withNote) {
      panel = 'notes'
      editing = value
    }
  }

  function deleteNote(value: string) {
    saved.notes = saved.notes.filter((n) => n.cfi !== value)
    keep()
    void view?.deleteAnnotation({ value })
  }

  function editNote(value: string, words: string) {
    saved.notes = saved.notes.map((n) => (n.cfi === value ? { ...n, note: words } : n))
    keep()
  }

  function toggleBookmark() {
    if (!cfi) return
    saved.bookmarks = bookmarked
      ? saved.bookmarks.filter((b) => b.cfi !== cfi)
      : [...saved.bookmarks, { cfi, label: chapter || t('progressValue', { percent: percent() }) }]
    keep()
  }

  const percent = () => Math.round(fraction * 100)

  function slide(event: Event) {
    const value = Number((event.currentTarget as HTMLInputElement).value) / 1000
    void view?.goToFraction(value)
  }

  function openExternal(href: string) {
    if (/^(https?|mailto):/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
  }

  onMount(() => {
    const root = document.documentElement
    const media = matchMedia('(prefers-color-scheme: dark)')
    const theme = () => (dark = root.dataset.theme ? root.dataset.theme === 'dark' : media.matches)
    theme()
    const observer = new MutationObserver(theme)
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    media.addEventListener('change', theme)

    const element = document.createElement('foliate-view') as FoliateView
    element.style.cssText = 'display:block;width:100%;height:100%'
    let closed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    /** Writes a place not yet kept: half a second after a turn, or at once when the reader leaves. */
    const keepPlace = () => {
      if (!timer) return
      clearTimeout(timer)
      timer = undefined
      saved.position = cfi
      saved.fraction = fraction
      keep()
    }
    const hidden = () => {
      if (document.visibilityState === 'hidden') keepPlace()
    }
    // a phone may end a hidden page with no pagehide
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', keepPlace)
    element.addEventListener('relocate', (event) => {
      const detail = (event as CustomEvent).detail
      fraction = detail.fraction ?? 0
      chapter = detail.tocItem?.label ?? ''
      chapterHref = detail.tocItem?.href ?? ''
      cfi = detail.cfi ?? ''
      clearTimeout(timer)
      timer = setTimeout(keepPlace, 500)
    })
    element.addEventListener('load', (event) => {
      const { doc, index } = (event as CustomEvent).detail as { doc: Document; index: number }
      // a press would tell another site of it, whatever the reader does with the link
      for (const link of doc.querySelectorAll('[ping]')) link.removeAttribute('ping')
      doc.addEventListener('keydown', onKey)
      const read = () => readSelection(doc, index)
      doc.addEventListener('pointerup', read)
      doc.addEventListener('keyup', read)
      // WebKit runs no listener inside a frame sandboxed without scripts: the selection is
      // also read from here, a few times a second while the book is open, and so are the
      // page's links and focus (frame-relay.ts)
      pages.set(index, doc)
      if (listenersRun(doc)) relays.delete(index)
      else {
        relays.set(index, relayLinks(doc))
        // refocus sends the focus back to the start: Tab passes the page by, or it never gets on
        ;(doc.defaultView?.frameElement as HTMLElement | null | undefined)?.setAttribute(
          'tabindex',
          '-1',
        )
      }
    })
    const pages = new Map<number, Document>()
    const relays = new Map<number, LinkRelay>()
    // a key pressed in a page where no listener runs reaches the viewer instead
    const refocus = () => {
      if (relays.size && document.activeElement === element) shell.focus({ preventScroll: true })
    }
    const blur = () => setTimeout(refocus)
    window.addEventListener('blur', blur)
    const follow = (index: number, raw: string) => {
      const href = element.book?.sections?.[index]?.resolveHref?.(raw) ?? raw
      if (element.book?.isExternal?.(href)) openExternal(raw)
      else void element.goTo(href)
    }
    const readPages = () => {
      refocus()
      for (const [index, relay] of relays) {
        const link = relay.clicked()
        if (link) follow(index, link.href)
      }
      for (const [index, doc] of pages) {
        if (!doc.defaultView) {
          pages.delete(index)
          relays.delete(index)
          continue
        }
        const sel = doc.getSelection()
        const text = sel && !sel.isCollapsed ? sel.toString().trim() : ''
        if (text) {
          if (selection?.index !== index || selection.text !== text) readSelection(doc, index)
          return
        }
      }
      if (selection) selection = null
    }
    // only while the tab is in front: behind, nobody clicks or selects in the pages
    // (docs/spec/shell.md, Background tabs rest)
    const stopPoll = whileFront(front, () => {
      const poll = setInterval(readPages, 300)
      return () => clearInterval(poll)
    })
    element.addEventListener('draw-annotation', (event) => {
      const { draw } = (event as CustomEvent).detail
      draw(Overlayer.highlight, { color: HIGHLIGHT })
    })
    element.addEventListener('show-annotation', (event) => {
      panel = 'notes'
      editing = (event as CustomEvent).detail.value
    })
    element.addEventListener('external-link', (event) => {
      event.preventDefault()
      openExternal((event as CustomEvent).detail.href_)
    })
    // eslint-disable-next-line svelte/no-dom-manipulating -- Foliate owns the view in this host.
    host.append(element)
    void (async () => {
      await element.open(book)
      if (closed) return
      view = element
      element.renderer.setStyles?.(bookCss())
      if (!fixed) element.renderer.setAttribute('flow', appearance.flow)
      await element.init(
        saved.position ? { lastLocation: saved.position } : { showTextStart: true },
      )
      for (const note of saved.notes) await element.addAnnotation({ value: note.cfi })
    })()
    return () => {
      closed = true
      view = null
      stopPoll()
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', keepPlace)
      keepPlace()
      observer.disconnect()
      media.removeEventListener('change', theme)
      element.close?.()
      element.remove()
      book.destroy?.()
    }
  })

  const label = (item: FoliateTocItem) =>
    typeof item.label === 'string' ? item.label.trim() : String(item.label ?? '')
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="eb" tabindex="-1" onkeydown={onKey} bind:this={shell}>
  <div class="eb-bar" role="toolbar">
    <button
      type="button"
      class="eb-button"
      aria-expanded={panel !== null}
      aria-controls={panelId}
      aria-label={t('sidePanel')}
      title={t('sidePanel')}
      onclick={() => (panel = panel ? null : 'contents')}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10" /></svg>
    </button>
    <button
      type="button"
      class="eb-button"
      aria-pressed={bookmarked}
      aria-label={bookmarked ? t('removeBookmark') : t('addBookmark')}
      title={bookmarked ? t('removeBookmark') : t('addBookmark')}
      onclick={toggleBookmark}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" class:filled={bookmarked}
        ><path d="M6 3h12v18l-6-4-6 4z" /></svg
      >
    </button>
    {#if !fixed}
      <button
        type="button"
        class="eb-button"
        aria-expanded={appearanceOpen}
        aria-label={t('appearance')}
        title={t('appearance')}
        onclick={() => (appearanceOpen = !appearanceOpen)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"
          ><path d="M4 20 10 4l6 16M6.5 14h7M17 20l2.5-7 2.5 7" /></svg
        >
      </button>
    {/if}
    <span class="eb-chapter">{chapter}</span>
  </div>

  {#if appearanceOpen && !fixed}
    <div class="eb-appearance gladoffice-form" role="group" aria-label={t('appearance')}>
      <div class="eb-row">
        <span>{t('fontSize')}</span>
        <button
          type="button"
          class="eb-button"
          aria-label={t('smaller')}
          title={t('smaller')}
          disabled={appearance.fontSize <= 60}
          onclick={() => setAppearance({ fontSize: appearance.fontSize - 10 })}>A−</button
        >
        <span class="eb-value">{appearance.fontSize}%</span>
        <button
          type="button"
          class="eb-button"
          aria-label={t('larger')}
          title={t('larger')}
          disabled={appearance.fontSize >= 250}
          onclick={() => setAppearance({ fontSize: appearance.fontSize + 10 })}>A+</button
        >
      </div>
      <div class="eb-row">
        <span id="eb-line-spacing">{t('lineSpacing')}</span>
        <Select
          labelledby="eb-line-spacing"
          value={appearance.lineHeight}
          options={SPACINGS.map((spacing) => ({ value: spacing, label: String(spacing) }))}
          onchange={(e) => setAppearance({ lineHeight: Number(e.currentTarget.value) })}
        />
      </div>
      <div class="eb-row" role="radiogroup" aria-label={t('pageColors')}>
        <span>{t('pageColors')}</span>
        {#each ['light', 'sepia', 'night'] as const as colors (colors)}
          <button
            type="button"
            class="eb-choice"
            role="radio"
            aria-checked={appearance.pages === colors ||
              (appearance.pages === 'auto' && colors === (dark ? 'night' : 'light'))}
            onclick={() => setAppearance({ pages: colors as PageColors })}>{t(colors)}</button
          >
        {/each}
      </div>
      <div class="eb-row" role="radiogroup" aria-label={t('layout')}>
        <span>{t('layout')}</span>
        {#each ['paginated', 'scrolled'] as const as flow (flow)}
          <button
            type="button"
            class="eb-choice"
            role="radio"
            aria-checked={appearance.flow === flow}
            onclick={() => setAppearance({ flow })}>{t(flow)}</button
          >
        {/each}
      </div>
    </div>
  {/if}

  <div class="eb-main">
    {#if panel}
      <aside class="eb-panel" id={panelId} aria-label={t('sidePanel')}>
        <div
          class="eb-tabs"
          role="tablist"
          tabindex="-1"
          aria-label={t('sidePanel')}
          onkeydown={(event) =>
            tabListKeydown(
              event,
              [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')],
              getComputedStyle(event.currentTarget).direction === 'rtl',
            )}
        >
          {#each ['contents', 'bookmarks', 'notes'] as const as tab (tab)}
            <button
              type="button"
              role="tab"
              class="eb-tab"
              aria-selected={panel === tab}
              tabindex={panel === tab ? 0 : -1}
              onclick={() => (panel = tab)}>{t(tab)}</button
            >
          {/each}
        </div>
        <div class="eb-list" role="tabpanel">
          {#if panel === 'contents'}
            {#if book.toc?.length}
              {@render items(book.toc)}
            {:else}
              <p class="eb-empty">{t('noContents')}</p>
            {/if}
          {:else if panel === 'bookmarks'}
            {#if saved.bookmarks.length}
              <ul>
                {#each saved.bookmarks as mark (mark.cfi)}
                  <li class="eb-item">
                    <button type="button" class="eb-link" onclick={() => view?.goTo(mark.cfi)}
                      >{mark.label}</button
                    >
                    <button
                      type="button"
                      class="eb-small"
                      onclick={() => {
                        saved.bookmarks = saved.bookmarks.filter((b) => b.cfi !== mark.cfi)
                        keep()
                      }}>{t('deleteBookmark')}</button
                    >
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="eb-empty">{t('noBookmarks')}</p>
            {/if}
          {:else if saved.notes.length}
            <ul>
              {#each saved.notes as note (note.cfi)}
                <li class="eb-item eb-note">
                  <button type="button" class="eb-link" onclick={() => view?.goTo(note.cfi)}
                    >“{note.text}”</button
                  >
                  {#if editing === note.cfi || note.note}
                    <!-- svelte-ignore a11y_autofocus -->
                    <textarea
                      aria-label={t('note')}
                      placeholder={t('note')}
                      value={note.note ?? ''}
                      autofocus={editing === note.cfi}
                      oninput={(e) => editNote(note.cfi, e.currentTarget.value)}></textarea>
                  {:else}
                    <button type="button" class="eb-small" onclick={() => (editing = note.cfi)}
                      >{t('addNote')}</button
                    >
                  {/if}
                  <button type="button" class="eb-small" onclick={() => deleteNote(note.cfi)}
                    >{t('deleteNote')}</button
                  >
                </li>
              {/each}
            </ul>
          {:else}
            <p class="eb-empty">{t('noNotes')}</p>
          {/if}
        </div>
      </aside>
    {/if}

    <div class="eb-stage" style:background={pages.background}>
      <button
        type="button"
        class="eb-turn"
        aria-label={t('previousPage')}
        title={t('previousPage')}
        onclick={() => turn('goLeft')}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg>
      </button>
      <div class="eb-view" bind:this={host}></div>
      <button
        type="button"
        class="eb-turn"
        aria-label={t('nextPage')}
        title={t('nextPage')}
        onclick={() => turn('goRight')}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
      </button>
    </div>
  </div>

  <div class="eb-foot gladoffice-form">
    <!-- in the footer row, so a selection never reflows the page being read -->
    {#if selection}
      <div class="eb-selection" role="toolbar">
        <button type="button" class="eb-choice" onclick={() => addHighlight(false)}
          >{t('highlight')}</button
        >
        <button type="button" class="eb-choice" onclick={() => addHighlight(true)}
          >{t('addNote')}</button
        >
      </div>
    {/if}
    <input
      type="range"
      min="0"
      max="1000"
      step="1"
      value={Math.round(fraction * 1000)}
      aria-label={t('progress')}
      aria-valuetext={`${chapter} ${t('progressValue', { percent: percent() })}`}
      onchange={slide}
    />
    <span class="eb-where">{chapter}</span>
    <span class="eb-value">{t('progressValue', { percent: percent() })}</span>
  </div>
</div>

{#snippet items(list: FoliateTocItem[])}
  <ul>
    {#each list as item, i (i)}
      <li>
        <button
          type="button"
          class="eb-link"
          aria-current={item.href && item.href === chapterHref ? 'location' : undefined}
          onclick={() => item.href && view?.goTo(item.href)}>{label(item)}</button
        >
        {#if item.subitems?.length}{@render items(item.subitems)}{/if}
      </li>
    {/each}
  </ul>
{/snippet}

<style>
  .eb {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    color: var(--text);
  }
  .eb-bar,
  .eb-foot {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-2);
    border-bottom: 1px solid var(--border);
  }
  .eb-selection {
    display: flex;
    gap: var(--space-2);
  }
  /* no taller than the footer's text, so the row keeps its height */
  .eb-selection .eb-choice {
    padding-block: 0;
  }
  .eb-foot {
    border-bottom: 0;
    border-top: 1px solid var(--border);
  }
  .eb-foot input {
    flex: 1;
    min-width: 80px;
    cursor: pointer;
  }
  .eb-chapter,
  .eb-where {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--text-muted);
    min-width: 0;
  }
  .eb-where {
    max-width: 40%;
  }
  .eb-value {
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
  }
  .eb-button,
  .eb-turn,
  .eb-choice,
  .eb-tab,
  .eb-link,
  .eb-small {
    font: inherit;
    color: inherit;
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .eb-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 32px;
    height: 32px;
    padding: 0 var(--space-1);
  }
  .eb-button:hover,
  .eb-choice:hover,
  .eb-tab:hover,
  .eb-link:hover,
  .eb-small:hover {
    background: var(--bg-hover);
  }
  .eb-button[aria-pressed='true'],
  .eb-button[aria-expanded='true'],
  .eb-choice[aria-checked='true'],
  .eb-tab[aria-selected='true'] {
    border-color: var(--border-strong);
    background: var(--active-bg);
  }
  svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  svg.filled {
    fill: currentColor;
  }
  /* the page-turn arrows beside the page keep their size; toolbar icons are 16 px */
  .eb-turn svg {
    width: 18px;
    height: 18px;
  }
  .eb-choice {
    padding: var(--space-1) var(--space-2);
    border-color: var(--border);
  }
  .eb-appearance {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-4);
    padding: var(--space-2);
    border-bottom: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .eb-row {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .eb-row > span:first-child {
    color: var(--text-muted);
    margin-inline-end: var(--space-1);
  }
  .eb-main {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .eb-panel {
    width: min(300px, 80vw);
    flex: none;
    display: flex;
    flex-direction: column;
    border-inline-end: 1px solid var(--border);
    background: var(--surface);
    min-height: 0;
  }
  .eb-tabs {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-1);
    border-bottom: 1px solid var(--border);
  }
  .eb-tab {
    flex: 1;
    padding: var(--space-1);
  }
  .eb-list {
    overflow: auto;
    padding: var(--space-2);
    min-height: 0;
  }
  .eb-list ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .eb-list ul ul {
    padding-inline-start: var(--space-3);
  }
  .eb-link {
    display: block;
    width: 100%;
    text-align: start;
    padding: var(--space-1);
  }
  .eb-link[aria-current='location'] {
    background: var(--active-bg);
    font-weight: 600;
  }
  .eb-item {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1);
    padding-block: var(--space-1);
    border-bottom: 1px solid var(--border);
  }
  .eb-item .eb-link {
    flex: 1;
    width: auto;
  }
  .eb-note textarea {
    width: 100%;
    min-height: 3em;
    font: inherit;
    color: inherit;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
  }
  .eb-small {
    padding: 0 var(--space-1);
    color: var(--text-muted);
  }
  .eb-empty {
    color: var(--text-muted);
    margin: 0;
  }
  .eb-stage {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: stretch;
  }
  .eb-view {
    flex: 1;
    min-width: 0;
  }
  .eb-turn {
    flex: none;
    width: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    border-radius: 0;
  }
  .eb-turn:hover {
    background: var(--bg-hover);
  }
  @media (max-width: 600px) {
    .eb-turn {
      width: 28px;
    }
    .eb-panel {
      position: absolute;
      inset-block: 0;
      inset-inline-start: 0;
      z-index: 1;
    }
  }
</style>
