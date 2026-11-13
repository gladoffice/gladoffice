<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import PageThumbnail from '../components/canvas/PageThumbnail.svelte'
  import { locale, localized, t } from '../i18n'
  import type { Template, TemplateMeta } from '../types'
  import { pageHeight } from '../utils/pages'
  import { galleryHref } from './galleryUrl'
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
    busy,
    lang,
    styles = [],
    uses = [],
    onLang,
    categoryLabel = (id) => id,
    onUse,
    onClose,
  }: {
    meta: TemplateMeta
    template: Template | null
    /** the template could not be loaded: nothing to show, but it can still be opened */
    failed?: boolean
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
  } = $props()

  let page = $state(0)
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
  const currentPage = $derived(pages[Math.min(page, pages.length - 1)])
  const longPage = $derived(!!template && pageHeight(template, currentPage) > template.height * 1.3)
  // fit the page inside the stage
  const fitW = $derived(
    stageW && stageH ? Math.min(stageW, (stageH * meta.width) / meta.height) : 0,
  )

  /** each fact: its label, its value and, for the size, the gallery on it */
  const facts = $derived<[string, string, string?][]>([
    [
      t('Size'),
      `${meta.width} × ${meta.height} px`,
      galleryHref({ size: `s:${meta.width}x${meta.height}` }),
    ],
    ...(meta.artwork
      ? []
      : [[t('Pages'), String(meta.pageCount ?? pages.length ?? 1)] as [string, string]]),
  ])

  $effect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Enter on a link follows it
      if (e.key === 'Enter' && (e.target as Element | null)?.closest?.('a[href]')) return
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

{#snippet factRow([label, value, href]: [string, string, string?])}
  <div>
    <dt class="text-ink-400">{label}</dt>
    <dd class="font-medium text-ink-800">
      {#if href}<a
          {href}
          class="cursor-pointer underline-offset-2 transition-colors hover:text-brand-700 hover:underline"
          >{value}</a
        >{:else}{value}{/if}
    </dd>
  </div>
{/snippet}

<div
  role="presentation"
  class="fixed inset-0 z-[90] flex items-center justify-center bg-scrim/50 p-3 sm:p-6"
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
    class="template-preview flex max-h-full w-full max-w-5xl flex-col overflow-y-auto rounded-2xl bg-surface shadow-2xl outline-none md:flex-row"
  >
    <!-- stage -->
    <div class="template-preview-stage flex min-h-0 flex-1 flex-col bg-ink-100/60 p-4">
      <div
        bind:clientWidth={stageW}
        bind:clientHeight={stageH}
        class="flex min-h-[260px] flex-1 items-center justify-center md:min-h-[520px]"
      >
        {#if meta.artwork && fitW > 0}
          <!-- the file itself: an SVG plays its own CSS animation in an image, no script -->
          <img
            src={meta.artwork}
            alt=""
            data-preview-artwork
            class="rounded-md shadow-lg"
            style:width="{fitW}px"
            style:aspect-ratio="{meta.width} / {meta.height}"
          />
        {:else if template && fitW > 0 && longPage}
          <!-- a long web page: full width of the stage, scroll to read it all -->
          <div
            class="artboard-scroll overflow-y-auto overflow-x-hidden rounded-md shadow-lg"
            style:max-height="{stageH}px"
            style:width="{stageW}px"
          >
            <PageThumbnail
              page={currentPage}
              width={template.width}
              height={pageHeight(template, currentPage)}
              targetWidth={stageW}
            />
          </div>
        {:else if template && fitW > 0}
          <div class="overflow-hidden rounded-md shadow-lg">
            <PageThumbnail
              page={currentPage}
              width={template.width}
              height={template.height}
              targetWidth={fitW}
            />
          </div>
        {:else if !failed}
          <div
            class="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 border-t-brand-600"
          ></div>
        {/if}
      </div>
      {#if template && pages.length > 1}
        <!-- a scroller clips both axes: p-0.5 keeps room for the chosen page's 2px ring -->
        <div class="template-preview-pages -mx-0.5 mt-2.5 flex gap-2 overflow-x-auto p-0.5 pb-1">
          {#each pages as p, i (p.id)}
            <button
              type="button"
              onclick={() => (page = i)}
              aria-label={t('Page {n}', { n: i + 1 })}
              class="shrink-0 overflow-hidden rounded {i === page
                ? 'ring-2 ring-brand-500'
                : 'opacity-70 ring-1 ring-ink-200 hover:opacity-100'}"
            >
              <PageThumbnail
                page={p}
                width={template.width}
                height={template.height}
                targetWidth={template.width >= template.height ? 72 : 44}
              />
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <!-- facts -->
    <div class="flex w-full shrink-0 flex-col gap-4 p-5 md:w-[22.5rem]">
      <div class="flex items-start justify-between gap-3">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wide text-brand-600">
            {t(categoryLabel(meta.category))}
          </p>
          <h2 class="mt-1 text-lg font-bold leading-snug text-ink-950">{loc.name}</h2>
        </div>
        <button
          type="button"
          onclick={onClose}
          aria-label={t('Close')}
          class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-400 hover:bg-ink-100 hover:text-ink-700"
        >
          ✕
        </button>
      </div>
      {#if loc.description}
        <p class="text-sm leading-relaxed text-ink-500">{loc.description}</p>
      {/if}
      <dl class="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        {#each facts as fact (fact[0])}
          {@render factRow(fact)}
        {/each}
        {#if languages.length > 1}
          <div>
            <dt class="text-ink-400"><label for={langId}>{t('Language')}</label></dt>
            <!-- its keys are the list's own: not page turning or Use this template -->
            <dd
              role="none"
              onkeydown={(e) => {
                if (e.key !== 'Escape') e.stopPropagation()
              }}
            >
              <select
                id={langId}
                value={lang}
                onchange={(e) => onLang(e.currentTarget.value)}
                class="template-preview-lang w-full max-w-full rounded-md border border-ink-200 bg-surface px-1 py-0.5 font-medium text-ink-800 outline-none focus:border-brand-400 focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                {#each languages as option (option.code)}
                  <option value={option.code}>{languageLabel(option.code, option.original)}</option>
                {/each}
              </select>
            </dd>
          </div>
        {:else if lang !== 'und'}
          <div>
            <dt class="text-ink-400">{t('Language')}</dt>
            <dd class="font-medium text-ink-800">{languageLabel(lang, false)}</dd>
          </div>
        {/if}
        {#if meta.author}
          <div class="min-w-0" data-made-with>
            <dt class="text-ink-400">{t('Made with')}</dt>
            <dd>
              <a
                href={galleryHref({ authors: [meta.author] })}
                class="cursor-pointer font-medium text-ink-800 underline-offset-2 transition-colors hover:text-brand-700 hover:underline"
                >{meta.author}</a
              >
            </dd>
          </div>
        {/if}
        {#if styles.length}
          <div class="min-w-0" data-styles>
            <dt class="text-ink-400">{t('Style|design style')}</dt>
            <dd class="flex flex-wrap gap-x-2 font-medium text-ink-800">
              {#each styles as style (style.id)}
                {#if style.name}
                  <a
                    href={galleryHref({ style: style.id })}
                    class="cursor-pointer underline-offset-2 transition-colors hover:text-brand-700 hover:underline"
                    >{style.name}</a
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
          <div class="min-w-0" data-uses>
            <dt class="text-ink-400">{t('Use|what a template is for')}</dt>
            <dd class="flex flex-wrap gap-x-2 font-medium text-ink-800">
              {#each uses as use (use.id)}
                {#if use.name}
                  <a
                    href={galleryHref({ uses: [use.id] })}
                    class="cursor-pointer underline-offset-2 transition-colors hover:text-brand-700 hover:underline"
                    >{use.name}</a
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
        <div class="flex flex-wrap gap-1">
          {#each loc.tags.slice(0, 8) as tag, i (i)}
            <a
              href={galleryHref({ tag })}
              class="cursor-pointer rounded-full bg-ink-100 px-2 py-0.5 text-[11px] text-ink-600 transition-colors hover:bg-ink-200 hover:text-ink-900"
              >{tag}</a
            >
          {/each}
        </div>
      {/if}
      <div class="mt-auto">
        <button
          type="button"
          disabled={busy || (!template && !failed && !meta.artwork)}
          onclick={onUse}
          class="w-full rounded-xl bg-brand-600 py-3 text-sm font-semibold text-on-brand transition-colors hover:bg-brand-700"
        >
          {busy ? t('Opening…') : t('Use this template')}
        </button>
      </div>
    </div>
  </div>
</div>
