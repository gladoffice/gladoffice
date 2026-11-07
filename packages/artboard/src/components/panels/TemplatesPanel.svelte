<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Search } from 'lucide'
  import type { TemplateMeta } from '../../types'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import { catalogCategories, loadCatalog, searchCatalog } from '../../gallery/catalogSearch'
  import { sameAspect } from '../../utils/lang'
  import { resolveKind } from '../../export/html/kind'
  import { getEditorConfig } from '../config'
  import { panelTemplates, sizeOf, templateSizes } from './panelTemplates'
  import { previewsContent } from './templates'
  import { readTilePreview, storeTilePreview, type TilePreview } from './templatePreview'
  import { inView } from '@gladoffice/ui/in-view'
  import Icon from '../ui/Icon.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import TemplateTile from './TemplateTile.svelte'
  import MyTemplates from './MyTemplates.svelte'

  /**
   * Template gallery: searchable, lazily-rendered thumbnails. Each editor offers its own
   * kinds of template, in every language (docs/spec/editors.md, Templates).
   */
  const PAGE = 60
  // a size offered on its own in Design's size menu; rarer ones are under "All sizes"
  const COMMON_SIZE = 10
  const library = getEditorConfig().templates
  const loadTemplate = library?.load
  const categoryLabel = library?.categoryLabel
  const label = (category: string) => (categoryLabel ? t(categoryLabel(category)) : category)
  const countedLabel = (category: string, count: number) =>
    t('{category} ({count})', {
      category,
      count: new Intl.NumberFormat(locale.current).format(count),
    })

  const kind = $derived(resolveKind(editor.doc))
  const web = $derived(kind === 'site' || kind === 'app')
  let templates = $state.raw<TemplateMeta[]>([])
  const summaries = $derived(panelTemplates(library?.index ?? [], kind))

  let query = $state('')
  // Design: a category and a size ('this' is the open design's shape)
  let category = $state('all')
  let size = $state('this')
  // Slides: one of the presentation sizes, or all
  let deckSize = $state('all')
  // Website & App: websites or app screens, the open document's own kind first
  let webCategory = $state<string | null>(null)

  let loading = $state(true)
  let failed = $state(false)
  let retry = $state(0)
  $effect(() => {
    const inScope = scope
    void retry
    if (!library) {
      loading = false
      return
    }
    let alive = true
    loading = true
    failed = false
    void loadCatalog(library, inScope)
      .then((metas) => {
        if (!alive) return
        templates = metas
        loading = false
      })
      .catch(() => {
        if (!alive) return
        failed = true
        loading = false
      })
    return () => {
      alive = false
    }
  })

  // ranked ids for the query, once the search data and lexicon shards it needs are in
  let hits = $state.raw<string[] | null>(null)
  let pending = $state(false)
  $effect(() => {
    const q = query.trim()
    const lang = locale.current
    const inScope = scope
    void retry
    hits = null
    if (!q || !library) {
      pending = false
      return
    }
    let alive = true
    pending = true
    void searchCatalog(library, q, lang, inScope)
      .then((ids) => {
        if (!alive) return
        hits = ids
        pending = false
      })
      .catch(() => {
        if (!alive) return
        failed = true
        pending = false
      })
    return () => {
      alive = false
    }
  })

  const docSize = $derived({ width: editor.doc.width, height: editor.doc.height })
  const sizeMatches = $derived(templates.filter((m) => sameAspect(m, docSize)).length)
  // 'this' with nothing of this size in the loaded scope shows all sizes
  const sizeShown = $derived(size === 'this' && !sizeMatches ? 'all' : size)
  const sizes = $derived(templateSizes(templates))
  const categories = $derived(catalogCategories({ index: summaries }))
  const webCategories = $derived(
    catalogCategories({ index: summaries, categories: ['website', 'mobile-app'] })
      .map((value) => ({ value, count: summaries.filter((m) => m.category === value).length }))
      .filter(({ count }) => count > 0),
  )
  const webShown = $derived(webCategory ?? (kind === 'app' ? 'mobile-app' : 'website'))
  const scope = $derived(
    kind === 'deck'
      ? ['presentation']
      : web
        ? [webShown]
        : category === 'all'
          ? categories
          : [category],
  )

  const filtered = $derived.by(() => {
    const q = query.trim()
    let list = templates
    if (q) {
      if (!hits) return []
      const byId = new Map(templates.map((meta) => [meta.id, meta]))
      list = hits
        .map((id) => byId.get(id))
        .filter((meta): meta is TemplateMeta => meta !== undefined)
    }
    if (kind === 'deck') {
      if (deckSize !== 'all') list = list.filter((m) => sizeOf(m) === deckSize)
    } else if (web) {
      if (categories.includes(webShown)) list = list.filter((m) => m.category === webShown)
    } else {
      if (size === 'this' && sizeMatches) list = list.filter((m) => sameAspect(m, docSize))
      else if (size !== 'this' && size !== 'all') list = list.filter((m) => sizeOf(m) === size)
      if (category !== 'all') list = list.filter((m) => m.category === category)
    }
    return list
  })
  // a new result list starts again with its first page of tiles
  let shown = $derived.by(() => {
    void filtered
    return PAGE
  })

  // the tiles: each template as it is, or with this page's content (template-semantics.md,
  // Preview); the switch shows only where the two differ
  let tilePreview = $state<TilePreview>(readTilePreview())
  const contentDiffers = $derived(
    !editor.masterView && previewsContent(editor.doc, editor.pageIndex, scope),
  )
  const withContent = $derived(contentDiffers && tilePreview === 'content')
  const choosePreview = (preview: TilePreview) => {
    tilePreview = preview
    storeTilePreview(preview)
  }

  const SELECT =
    'min-w-0 rounded-lg border border-ink-200 bg-surface px-1.5 py-1 text-xs text-ink-700 outline-none focus:border-brand-400'
</script>

{#if contentDiffers}
  <div
    role="group"
    aria-label={t('Preview')}
    data-template-preview
    class="flex items-center gap-2 px-3 pb-2 pt-1"
  >
    <span class="shrink-0 text-[11px] font-semibold uppercase tracking-wide text-ink-400"
      >{t('Preview')}</span
    >
    <Segmented
      options={[
        {
          value: 'template',
          label: t('Template'),
          title: t('Each template with its own sample content'),
        },
        {
          value: 'content',
          label: t('My content'),
          title: t('Each template with this page’s content'),
        },
      ]}
      value={tilePreview}
      onChange={choosePreview}
    />
  </div>
{/if}
<!-- Slides: the user's own templates first (Save as template) -->
{#if kind === 'deck'}<MyTemplates {withContent} />{/if}
{#if !summaries.length || !loadTemplate}
  <div class="px-6 py-10 text-center text-xs text-ink-400">{t('No templates available.')}</div>
{:else}
  <div class="flex flex-col">
    <div class="px-3 pb-1 pt-1">
      <label
        class="flex items-center gap-2 rounded-lg border border-ink-200 bg-surface px-2.5 py-1.5 text-xs text-ink-700 focus-within:border-brand-400"
      >
        <Icon icon={Search} size={14} class="shrink-0 text-ink-400" />
        <input
          type="text"
          bind:value={query}
          placeholder={t('Search templates')}
          class="w-full bg-transparent outline-none placeholder:text-ink-400"
        />
      </label>
      {#if kind === 'deck'}
        {#if sizes.length > 1}
          <div class="mt-2">
            <Segmented
              options={[
                { value: 'all', label: t('All sizes') },
                ...sizes.map(({ size, count }) => ({
                  value: size,
                  label: countedLabel(size, count),
                })),
              ]}
              value={deckSize}
              onChange={(m) => (deckSize = m)}
            />
          </div>
        {/if}
      {:else if web}
        {#if webCategories.length > 1}
          <div class="mt-2">
            <Segmented
              options={webCategories.map(({ value, count }) => ({
                value,
                label: countedLabel(label(value), count),
              }))}
              value={webShown}
              onChange={(m) => (webCategory = m)}
            />
          </div>
        {/if}
      {:else}
        <div class="mt-2 grid grid-cols-2 gap-1.5">
          <select bind:value={category} aria-label={t('Category')} class={SELECT}>
            <option value="all">{t('All categories')}</option>
            {#each categories as c (c)}
              <option value={c}>{label(c)}</option>
            {/each}
          </select>
          <select
            value={sizeShown}
            onchange={(event) => (size = event.currentTarget.value)}
            aria-label={t('Size')}
            class={SELECT}
          >
            {#if sizeMatches}
              <option value="this">{t('This size ({count})', { count: sizeMatches })}</option>
            {/if}
            <option value="all">{t('All sizes')}</option>
            {#each sizes.filter((s) => s.count >= COMMON_SIZE) as s (s.size)}
              <option value={s.size}>{countedLabel(s.size, s.count)}</option>
            {/each}
          </select>
        </div>
      {/if}
    </div>
    {#if failed}
      <div role="alert" class="px-6 py-4 text-xs text-ink-600">
        <p>{t('Could not load template')}</p>
        <button
          type="button"
          class="mt-2 rounded-lg border border-ink-200 px-3 py-2"
          onclick={() => retry++}>{t('Search')}</button
        >
      </div>
    {:else if loading || pending}
      <p class="px-6 py-4 text-xs text-ink-400">{t('Searching…')}</p>
    {:else if filtered.length === 0}
      <div class="px-6 py-10 text-center text-xs text-ink-400">
        {t('No templates match “{query}”.', { query: query.trim() })}
      </div>
    {:else}
      <div class="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2 p-3">
        {#each filtered.slice(0, shown) as meta (meta.id)}
          <TemplateTile {meta} {withContent} />
        {/each}
      </div>
      {#if shown < filtered.length}
        <div
          {@attach inView(() => (shown += PAGE), { rootMargin: '400px', repeat: true })}
          class="h-8"
        ></div>
      {/if}
    {/if}
  </div>
{/if}
