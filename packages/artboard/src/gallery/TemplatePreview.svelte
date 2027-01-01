<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. Modified by GladOffice. -->
<script lang="ts">
  import PageThumbnail from '../components/canvas/PageThumbnail.svelte'
  import { locale, localized, t } from '../i18n'
  import type { Page, Template, TemplateMeta } from '../types'
  import { docKindFor, pageHeight } from '../utils/pages'
  import type { FlyThroughShot } from '../fly-through/shot'
  import type { Snippet } from 'svelte'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { plainClick } from '@gladoffice/ui/plain-click'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { galleryHref, type GalleryFilters } from './galleryUrl'
  import { previewTexts, templateLanguageName, templateLanguages } from './templateLangs'

  /**
   * Look before you leap: a large preview of every page with the facts that
   * matter (size, pages, language, uses; docs/spec/shell.md, Home › Templates › Preview
   * facts). The size, the uses, the styles, the author and the tags link to the gallery
   * filtered by them (Preview facts link to the gallery).
   */
  let {
    meta,
    template,
    failed = false,
    onRetry,
    busy,
    lang,
    styles = [],
    uses = [],
    onLang,
    categoryLabel = (id) => id,
    onUse,
    onClose,
    page = $bindable(0),
    stagePage,
    stageSize,
    head,
    actions,
    pageActions,
    onLink,
    address = (href) => href,
  }: {
    meta: TemplateMeta
    template: Template | null
    /** the template could not be loaded: nothing to show, but it can still be opened */
    failed?: boolean
    /** a failed load tried again (its alert's Retry) */
    onRetry?: () => void
    busy: boolean
    /**
     * the language the preview shows the template in, one of its languages
     * (docs/spec/shell.md, Home › Templates › Preview language)
     */
    lang: string
    /**
     * the template's styles, named in the interface language; a name is undefined while
     * the names load, and the row keeps its place without showing ids
     */
    styles?: { id: string; name: string | undefined }[]
    /**
     * the template's uses (at most four), named in the interface language; a name is
     * undefined while the names load, and the row keeps its place without showing ids
     */
    uses?: { id: string; name: string | undefined }[]
    /** another of the template's languages was chosen */
    onLang: (lang: string) => void
    /** English category name; translated here */
    categoryLabel?: (id: string) => string
    onUse: () => void
    onClose: () => void
    /** the page shown, from 0 (the page strip's choice) */
    page?: number
    /**
     * in an editor: what the large page shows in place of the template's page (the user's
     * content in it, template-semantics.md, Preview)
     */
    stagePage?: Page
    /** the size `stagePage` is laid out for (the document's), when it is not the template's */
    stageSize?: { width: number; height: number }
    /** in an editor: above the facts (the Template | My content switch) */
    head?: Snippet
    /** in an editor: in place of Use this template (the choices, template-semantics.md) */
    actions?: Snippet
    /** in an editor: under each page of the strip, shown for one page too (One template page) */
    pageActions?: Snippet<[number]>
    /** in an editor: a fact's link filters the editor's library in place of the address */
    onLink?: (filters: Partial<GalleryFilters>) => void
    /** in the shell: a gallery address with what the gallery was opened for */
    address?: (href: string) => string
  } = $props()
  const linkTo = (filters: Partial<GalleryFilters>) => address(galleryHref(filters))

  /** a fact's link: its address, or in an editor the library filtered in place */
  const follow = (filters: Partial<GalleryFilters>) => (e: MouseEvent) => {
    if (!onLink || !plainClick(e)) return
    e.preventDefault()
    onLink(filters)
  }

  let stageW = $state(0)
  let stageH = $state(0)
  const langId = $props.id()

  // an entry another editor opens (TemplateMeta.artwork) is named in the interface language
  const loc = $derived(
    meta.artwork ? localized(meta, locale.current) : previewTexts(meta, template, lang),
  )
  const languages = $derived(templateLanguages(meta))
  const languageLabel = (code: string, original: boolean) => {
    const name = templateLanguageName(code, languages, locale.current)
    return original ? t('{language} (original)', { language: name }) : name
  }
  const pages = $derived(template?.pages ?? [])
  const kind = $derived(docKindFor(meta.category))
  /**
   * a fly-through template's pages with their fly-through still (fly-through.md, 2.3); the fly-through's code
   * loads only for a template with one
   */
  let shotOf = $state.raw<((p: Page, light?: boolean) => FlyThroughShot | undefined) | null>(null)
  $effect(() => {
    const shown = template
    shotOf = null
    if (!shown || !(shown.flyThrough || shown.pages.some((p) => p.flyThrough))) return
    const k = kind
    void import('../fly-through/shot').then(({ templateShot }) => {
      if (template === shown) shotOf = (p, light) => templateShot(shown, k, p, light)
    })
  })
  const currentPage = $derived(stagePage ?? pages[Math.min(page, pages.length - 1)])
  /** the large page's size: the document's for the user's content in it, else the template's */
  const size = $derived(
    stagePage && stageSize ? stageSize : (template ?? { width: meta.width, height: meta.height }),
  )
  const longPage = $derived(!!template && pageHeight(size, currentPage) > size.height * 1.3)
  // fit the page inside the stage
  const fitW = $derived(
    stageW && stageH ? Math.min(stageW, (stageH * size.width) / size.height) : 0,
  )

  /** each fact: its label, its value and, for the size, the gallery on it */
  const facts = $derived<[string, string, Partial<GalleryFilters>?][]>([
    [t('Size'), `${meta.width} × ${meta.height} px`, { size: `s:${meta.width}x${meta.height}` }],
    ...(meta.artwork
      ? []
      : [[t('Pages'), String(meta.pageCount ?? pages.length ?? 1)] as [string, string]]),
  ])

  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Enter on a link follows it, and on a control it presses it
      const target = e.target as Element | null
      if (e.key === 'Enter' && target?.closest?.('a[href], button, select, input')) return
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') page = Math.min(pages.length - 1, page + 1)
      else if (e.key === 'ArrowLeft') page = Math.max(0, page - 1)
      else if (e.key === 'Enter' && !busy) onUse()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
</script>

{#snippet factRow([label, value, filters]: [string, string, Partial<GalleryFilters>?])}
  <div>
    <dt class="fact-label">{label}</dt>
    <dd class="fact-value">
      {#if filters}<a href={linkTo(filters)} onclick={follow(filters)} class="fact-link">{value}</a
        >{:else}{value}{/if}
    </dd>
  </div>
{/snippet}

<div
  role="presentation"
  class="backdrop"
  onpointerdown={(e) => {
    if (e.target === e.currentTarget) onClose()
  }}
>
  <div
    {@attach (node) => {
      const before = document.activeElement as HTMLElement | null
      node.focus()
      return () => before?.focus()
    }}
    role="dialog"
    tabindex="-1"
    aria-modal="true"
    aria-label={loc.name}
    onkeydown={(e) => wrapTab(e.currentTarget, e)}
    class="template-preview"
  >
    <div class="template-preview-stage">
      <div bind:clientWidth={stageW} bind:clientHeight={stageH} class="stage-fit">
        {#if meta.artwork && fitW > 0}
          <!-- the file itself: an SVG plays its own CSS animation in an image, no script -->
          <img
            src={meta.artwork}
            alt=""
            data-preview-artwork
            class="preview-artwork"
            style:width="{fitW}px"
            style:aspect-ratio="{meta.width} / {meta.height}"
          />
        {:else if template && fitW > 0 && longPage}
          <!-- a long web page: full width of the stage, scroll to read it all -->
          <div
            class="artboard-scroll long-page"
            style:max-height="{stageH}px"
            style:width="{stageW}px"
          >
            <PageThumbnail
              page={currentPage}
              width={size.width}
              height={pageHeight(size, currentPage)}
              targetWidth={stageW}
              flyThrough={shotOf?.(currentPage!)}
              hints
            />
          </div>
        {:else if template && fitW > 0}
          <div class="page-frame">
            <PageThumbnail
              page={currentPage}
              width={size.width}
              height={size.height}
              targetWidth={fitW}
              flyThrough={shotOf?.(currentPage!)}
              hints
            />
          </div>
        {:else if !failed}
          <div class="loading" data-preview-loading></div>
        {:else if onRetry}
          <div role="alert" class="load-failed">
            <p>{t('Could not load template')}</p>
            <button type="button" class="retry" data-command="preview.Retry" onclick={onRetry}
              >{t('Retry')}</button
            >
          </div>
        {/if}
      </div>
      {#if template && (pages.length > 1 || pageActions)}
        <!-- a scroller clips both axes: p-0.5 keeps room for the chosen page's 2px ring -->
        <div class="template-preview-pages">
          {#each pages as p, i (p.id)}
            <div class="page-cell">
              <button
                type="button"
                onclick={() => (page = i)}
                aria-label={t('Page {n}', { n: i + 1 })}
                class="page-thumb"
                class:current={i === page}
                aria-current={i === page}
              >
                <PageThumbnail
                  page={p}
                  width={template.width}
                  height={template.height}
                  targetWidth={template.width >= template.height ? 72 : 44}
                  flyThrough={shotOf?.(p, true)}
                />
              </button>
              {@render pageActions?.(i)}
            </div>
          {/each}
        </div>
      {/if}
    </div>

    <div class="facts">
      <div class="facts-head">
        <div>
          <p class="category">
            {t(categoryLabel(meta.category))}
          </p>
          <h2 class="name">{loc.name}</h2>
        </div>
        <button type="button" onclick={onClose} aria-label={t('Close')} class="close"> ✕ </button>
      </div>
      {@render head?.()}
      {#if loc.description}
        <p class="description">{loc.description}</p>
      {/if}
      <dl class="fact-list">
        {#each facts as fact (fact[0])}
          {@render factRow(fact)}
        {/each}
        {#if languages.length > 1}
          <div>
            <dt class="fact-label"><span id="{langId}-label">{t('Language')}</span></dt>
            <!-- its keys are the list's own: not page turning or Use this template -->
            <dd
              role="none"
              onkeydown={(e) => {
                if (e.key !== 'Escape') e.stopPropagation()
              }}
            >
              <Select
                id={langId}
                labelledby="{langId}-label"
                value={lang}
                options={languages.map((option) => ({
                  value: option.code,
                  label: languageLabel(option.code, option.original),
                }))}
                onchange={(e) => onLang(e.currentTarget.value)}
                class="template-preview-lang"
              />
            </dd>
          </div>
        {:else if lang !== 'und'}
          <div>
            <dt class="fact-label">{t('Language')}</dt>
            <dd class="fact-value">{languageLabel(lang, false)}</dd>
          </div>
        {/if}
        {#if meta.author}
          <div class="fact" data-made-with>
            <dt class="fact-label">{t('Made with')}</dt>
            <dd>
              <a
                href={linkTo({ authors: [meta.author] })}
                onclick={follow({ authors: [meta.author] })}
                class="author-link">{meta.author}</a
              >
            </dd>
          </div>
        {/if}
        {#if styles.length}
          <div class="fact" data-styles>
            <dt class="fact-label">{t('Style|design style')}</dt>
            <dd class="fact-links">
              {#each styles as style (style.id)}
                {#if style.name}
                  <a
                    href={linkTo({ style: style.id })}
                    onclick={follow({ style: style.id })}
                    class="fact-link">{style.name}</a
                  >
                {:else}
                  <!-- the name is on its way: the line keeps its height, with no id -->
                  <span aria-hidden="true">&nbsp;</span>
                {/if}
              {/each}
            </dd>
          </div>
        {/if}
        {#if uses.length}
          <div class="fact" data-uses>
            <dt class="fact-label">{t('Use|what a template is for')}</dt>
            <dd class="fact-links">
              {#each uses as use (use.id)}
                {#if use.name}
                  <a
                    href={linkTo({ uses: [use.id] })}
                    onclick={follow({ uses: [use.id] })}
                    class="fact-link">{use.name}</a
                  >
                {:else}
                  <!-- the name is on its way: the line keeps its height, with no id -->
                  <span aria-hidden="true">&nbsp;</span>
                {/if}
              {/each}
            </dd>
          </div>
        {/if}
      </dl>
      {#if loc.tags.length > 0}
        <div class="tags">
          {#each loc.tags.slice(0, 8) as tag, i (i)}
            <a href={linkTo({ tag })} onclick={follow({ tag })} class="tag">{tag}</a>
          {/each}
        </div>
      {/if}
      <div class="use-row">
        {#if actions}
          {@render actions()}
        {:else}
          <button
            type="button"
            disabled={busy || (!template && !failed && !meta.artwork)}
            onclick={onUse}
            class="use"
            data-opens-document
          >
            {busy ? t('Opening…') : t('Use this template')}
          </button>
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  .fact-label {
    color: var(--color-ink-400);
  }

  .fact-value {
    font-weight: 500;
    color: var(--color-ink-800);
  }

  .fact-link {
    cursor: pointer;
    text-underline-offset: 2px;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .fact-link:hover {
      color: var(--color-brand-700);
      text-decoration-line: underline;
    }
  }

  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 90;
    display: flex;
    align-items: center;
    justify-content: center;
    background-color: color-mix(in oklab, var(--color-scrim) 50%, transparent);
    padding: 0.75rem;
  }

  @media (width >= 40rem) {
    .backdrop {
      padding: 1.5rem;
      /* below the window's own buttons, where the system draws them (title-bar.ts) */
      padding-top: max(1.5rem, var(--title-bar-height, 0px));
    }
  }

  .template-preview {
    display: flex;
    max-height: 100%;
    width: 100%;
    max-width: 64rem;
    flex-direction: column;
    overflow-y: auto;
    border-radius: 1rem;
    background-color: var(--color-surface);
    box-shadow: 0 25px 50px -12px var(--ab-black-25);
    outline-style: none;
  }

  @media (width >= 48rem) {
    .template-preview {
      flex-direction: row;
    }
  }

  .template-preview-stage {
    display: flex;
    /* a flex item: without min-width 0 a long page strip (a video's scenes) widens it past the dialog */
    min-width: 0;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    background-color: color-mix(in oklab, var(--color-ink-100) 60%, transparent);
    padding: 1rem;
  }

  /* src/editor.css stops the stage growing on small screens; it won over flex-1 before */
  @media (max-width: 767px) {
    .template-preview-stage {
      flex: none;
    }
  }

  .stage-fit {
    display: flex;
    min-height: 260px;
    flex: 1;
    align-items: center;
    justify-content: center;
  }

  @media (width >= 48rem) {
    .stage-fit {
      min-height: 520px;
    }
  }

  .preview-artwork {
    border-radius: 0.375rem;
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .long-page {
    overflow-x: hidden;
    overflow-y: auto;
    border-radius: 0.375rem;
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .page-frame {
    overflow: hidden;
    border-radius: 0.375rem;
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .load-failed {
    text-align: center;
    font-size: 0.875rem;
    color: var(--color-ink-600);
  }

  .load-failed .retry {
    margin-top: 0.5rem;
    border: 1px solid var(--color-ink-200);
    border-radius: 0.5rem;
    padding: 0.5rem 0.75rem;
    cursor: pointer;
  }

  .loading {
    height: 2rem;
    width: 2rem;
    animation: ab-spin 1s linear infinite;
    border-radius: calc(infinity * 1px);
    border-style: solid;
    border-width: 2px;
    border-color: var(--color-ink-200);
    border-top-color: var(--color-brand-600);
  }

  .template-preview-pages {
    margin-inline: -0.125rem;
    margin-top: 0.625rem;
    display: flex;
    gap: 0.5rem;
    overflow-x: auto;
    padding: 0.125rem;
    padding-bottom: 0.25rem;
  }

  .page-cell {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
  }

  .page-thumb {
    flex-shrink: 0;
    overflow: hidden;
    border-radius: 0.25rem;
    opacity: 70%;
    box-shadow: 0 0 0 1px var(--color-ink-200);
  }

  .page-thumb.current {
    opacity: 100%;
    box-shadow: 0 0 0 2px var(--color-brand-500);
  }

  @media (hover: hover) {
    .page-thumb:hover {
      opacity: 100%;
    }
  }

  .facts {
    display: flex;
    width: 100%;
    flex-shrink: 0;
    flex-direction: column;
    gap: 1rem;
    padding: 1.25rem;
  }

  @media (width >= 48rem) {
    .facts {
      width: 22.5rem;
    }
  }

  .facts-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .category {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-brand-600);
    text-transform: uppercase;
  }

  .name {
    margin-top: 0.25rem;
    font-size: 1.125rem;
    line-height: 1.375;
    font-weight: 700;
    color: var(--color-ink-950);
  }

  .close {
    display: flex;
    height: 2rem;
    width: 2rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .close:hover {
      color: var(--color-ink-700);
      background-color: var(--color-ink-100);
    }
  }

  .description {
    font-size: 0.875rem;
    line-height: 1.625;
    color: var(--color-ink-500);
  }

  .fact-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 0.75rem;
    row-gap: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  /* the Select fills the cell; its trigger keeps the facts' weight */
  .fact-list :global(.gladoffice-select) {
    width: 100%;
  }

  .fact-list :global(.template-preview-lang) {
    font-weight: 500;
    color: var(--color-ink-800);
  }

  .fact {
    min-width: 0;
  }

  .author-link {
    cursor: pointer;
    font-weight: 500;
    color: var(--color-ink-800);
    text-underline-offset: 2px;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .author-link:hover {
      color: var(--color-brand-700);
      text-decoration-line: underline;
    }
  }

  .fact-links {
    display: flex;
    flex-wrap: wrap;
    column-gap: 0.5rem;
    font-weight: 500;
    color: var(--color-ink-800);
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }

  .tag {
    cursor: pointer;
    border-radius: calc(infinity * 1px);
    background-color: var(--color-ink-100);
    padding-inline: 0.5rem;
    padding-block: 0.125rem;
    font-size: 11px;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .tag:hover {
      background-color: var(--color-ink-200);
      color: var(--color-ink-900);
    }
  }

  .use-row {
    margin-top: auto;
  }

  .use {
    width: 100%;
    border-radius: 0.75rem;
    background-color: var(--color-brand-600);
    padding-block: 0.75rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 600;
    color: var(--color-on-brand);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .use:hover {
      background-color: var(--color-brand-700);
    }
  }
</style>
