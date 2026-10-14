<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Search } from 'lucide'
  import type { TemplateMeta } from '../../types'
  import { editor } from '../../store/editorStore.svelte'
  import { locale, t } from '../../i18n'
  import type { TemplateSearch } from '../../search/templateSearch'
  import { basicSearch, getCatalogSearch } from '../../gallery/catalogSearch'
  import { catalogLanguages, languageName, rankByLanguage, sameAspect } from '../../utils/lang'
  import { resolveKind } from '../../export/html/kind'
  import { getEditorConfig } from '../config'
  import { panelTemplates, templateSizes } from './panelTemplates'
  import { inView } from '@gladoffice/ui/in-view'
  import Icon from '../ui/Icon.svelte'
  import Segmented from '../ui/Segmented.svelte'
  import TemplateTile from './TemplateTile.svelte'

  /** Template gallery: searchable, lazily-rendered thumbnails. */
  const PAGE = 60
  const library = getEditorConfig().templates
  // Slides offers presentations only, in every language (docs/spec/editors.md, Templates)
  const deck = $derived(resolveKind(editor.doc) === 'deck')
  const templates = $derived(panelTemplates(library?.index ?? [], deck))
  const loadTemplate = library?.load
  const categoryLabel = library?.categoryLabel

  let query = $state('')
  let category = $state('all')
  let lang = $state('mine')
  let sizeMode = $state<'this' | 'all'>('this')
  // in Slides: one of the presentation sizes, or all
  let deckSize = $state('all')
  const deckSizes = $derived(deck ? templateSizes(templates) : [])

  // the basic index answers at once; the catalog's multilingual one (shared with the
  // gallery, its data heavy) loads after the first query and takes over when ready
  let fullEngine = $state.raw<TemplateSearch | null>(null)
  $effect(() => {
    if (!library || !query.trim() || fullEngine) return
    let alive = true
    void getCatalogSearch(library).then((built) => {
      if (alive) fullEngine = built
    })
    return () => {
      alive = false
    }
  })
  const engine = $derived(fullEngine ?? (library ? basicSearch(library) : null))

  const docSize = $derived({ width: editor.doc.width, height: editor.doc.height })
  const sizeMatches = $derived(templates.filter((m) => sameAspect(m, docSize)).length)
  const onlyThisSize = $derived(sizeMode === 'this' && sizeMatches > 0)
  const categories = $derived([...new Set(templates.map((m) => m.category))])
  const languages = $derived(catalogLanguages(templates))

  const filtered = $derived.by(() => {
    const q = query.trim()
    let list = templates
    if (q && engine) {
      const byId = new Map(templates.map((meta) => [meta.id, meta]))
      list = engine
        .search(q)
        .map((id) => byId.get(id))
        .filter((meta): meta is TemplateMeta => meta !== undefined)
    }
    if (deck) {
      if (deckSize !== 'all') list = list.filter((m) => `${m.width}×${m.height}` === deckSize)
      return list
    }
    if (onlyThisSize) list = list.filter((m) => sameAspect(m, docSize))
    if (category !== 'all') list = list.filter((m) => m.category === category)
    if (lang !== 'mine' && lang !== 'all') list = list.filter((m) => m.lang === lang)
    // search relevance wins when searching; otherwise your language first
    if (!q && lang === 'mine') list = rankByLanguage(list, locale.current)
    return list
  })
  // a new result list starts again with its first page of tiles
  let shown = $derived.by(() => {
    void filtered
    return PAGE
  })

  const SELECT =
    'min-w-0 rounded-lg border border-ink-200 bg-surface px-1.5 py-1 text-xs text-ink-700 outline-none focus:border-brand-400'
</script>

{#if !templates.length || !loadTemplate}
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
      {#if deck}
        {#if deckSizes.length > 1}
          <div class="mt-2">
            <Segmented
              options={[
                { value: 'all', label: t('All sizes') },
                ...deckSizes.map(({ size, count }) => ({
                  value: size,
                  label: `${size} (${count})`,
                })),
              ]}
              value={deckSize}
              onChange={(m) => (deckSize = m)}
            />
          </div>
        {/if}
      {:else if sizeMatches > 0}
        <div class="mt-2">
          <Segmented
            options={[
              { value: 'this', label: t('This size ({count})', { count: sizeMatches }) },
              { value: 'all', label: t('All sizes') },
            ]}
            value={sizeMode}
            onChange={(m) => (sizeMode = m)}
          />
        </div>
      {/if}
      {#if !deck}
        <div class="mt-2 grid grid-cols-2 gap-1.5">
          <select bind:value={category} aria-label={t('Category')} class={SELECT}>
            <option value="all">{t('All categories')}</option>
            {#each categories as c (c)}
              <option value={c}>{categoryLabel ? t(categoryLabel(c)) : c}</option>
            {/each}
          </select>
          <select bind:value={lang} aria-label={t('Language of the design')} class={SELECT}>
            <option value="mine">{t('My language first')}</option>
            <option value="all">{t('All languages')}</option>
            {#each languages as { code, count } (code)}
              <option value={code}>{languageName(code, locale.current)} ({count})</option>
            {/each}
          </select>
        </div>
      {/if}
    </div>
    {#if filtered.length === 0}
      <div class="px-6 py-10 text-center text-xs text-ink-400">
        {t('No templates match “{query}”.', { query: query.trim() })}
      </div>
    {:else}
      <div class="grid grid-cols-2 gap-2 p-3">
        {#each filtered.slice(0, shown) as meta (meta.id)}
          <TemplateTile {meta} />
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
