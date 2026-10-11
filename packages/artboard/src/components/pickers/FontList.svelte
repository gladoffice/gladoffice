<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { Check, Search } from 'lucide'
  import {
    FONT_CATEGORIES,
    FEATURED_FONTS,
    SCRIPT_FILTERS,
    fontInfo,
    isCjkScript,
    searchFonts,
    supportsCjk,
    type FontInfo,
  } from '../../fonts/catalog'
  import { CJK_STYLE_LABELS, type CjkStyle } from '../../fonts/cjkStyles'
  import { ensureFont, ensurePreviewFont, previewable } from '../../fonts/loader'
  import { t } from '../../i18n'
  import { locale } from '../../i18n/locale.svelte'
  import Icon from '../ui/Icon.svelte'

  /**
   * Searchable, virtualized list over the self-hosted families. Each visible row loads
   * its family (only the Latin file is fetched for the name) so the name previews in its
   * own face; whole-file CJK families are not previewed (megabytes each).
   */
  let { value, onPick }: { value: string; onPick: (family: string) => void } = $props()

  const ROW_HEIGHT = 38
  const LIST_HEIGHT = 332

  /** Short per-script sample rendered next to the family name (avoids tofu). */
  function cjkSample(info: FontInfo): string | undefined {
    if (info.s.some((s) => s.includes('chinese'))) return '永字八法'
    if (info.s.includes('japanese')) return '永字体験'
    if (info.s.includes('korean')) return '한글'
    return undefined
  }

  let query = $state('')
  let category = $state('all')
  let script = $state('all')
  let cjkStyle = $state<CjkStyle | 'all'>('all')
  let scrollTop = $state(0)
  let list = $state<HTMLElement>()

  const cjkMode = $derived(isCjkScript(script))

  const items = $derived.by(() => {
    const results = searchFonts(query, cjkMode ? 'all' : category, {
      limit: 2000,
      script: script === 'all' ? undefined : script,
      cjkStyle: cjkMode && cjkStyle !== 'all' ? cjkStyle : undefined,
    })
    if (query.trim() || category !== 'all' || script !== 'all') return results
    // no filter: surface a curated set first, then everything by popularity
    const featured = FEATURED_FONTS.map((f) => fontInfo(f)).filter((f): f is FontInfo => !!f)
    const featuredSet = new Set(featured.map((f) => f.f))
    return [...featured, ...results.filter((f) => !featuredSet.has(f.f))]
  })

  const start = $derived(Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 4))
  const visible = $derived(
    items.slice(start, Math.min(items.length, start + Math.ceil(LIST_HEIGHT / ROW_HEIGHT) + 8)),
  )

  // the rows on screen preview their faces once scrolling rests, not every row passed on
  // the way (each is a download and a stylesheet change)
  $effect(() => {
    const families = visible.map((f) => f.f)
    const timer = setTimeout(() => families.forEach(ensurePreviewFont), 150)
    return () => clearTimeout(timer)
  })

  /** filters start the list over from the top */
  const filter = (apply: () => void) => {
    apply()
    scrollTop = 0
    list?.scrollTo({ top: 0 })
  }

  const chip = (active: boolean) =>
    `rounded-full px-2 py-0.5 text-[11px] font-semibold ${
      active ? 'bg-brand-600 text-on-brand' : 'bg-ink-100 text-ink-500 hover:bg-ink-200'
    }`
</script>

<div class="flex flex-col">
  <div class="border-b border-ink-100 p-2.5 pb-2">
    <div
      class="flex items-center gap-1.5 rounded-lg border border-ink-200 px-2 focus-within:border-brand-400"
    >
      <Icon icon={Search} size={13} class="text-ink-400" />
      <input
        {@attach (node) => node.focus()}
        value={query}
        oninput={(e) => filter(() => (query = e.currentTarget.value))}
        placeholder={t('Search {count} fonts…', {
          count: items.length.toLocaleString(locale.current),
        })}
        class="w-full bg-transparent py-1.5 text-sm outline-none placeholder:text-ink-400"
      />
    </div>
    <div class="mt-2 flex flex-wrap gap-1">
      {#if cjkMode}
        <button
          type="button"
          onclick={() => filter(() => (cjkStyle = 'all'))}
          class={chip(cjkStyle === 'all')}
        >
          {t('All')}
        </button>
        {#each Object.keys(CJK_STYLE_LABELS) as CjkStyle[] as s (s)}
          <button
            type="button"
            onclick={() => filter(() => (cjkStyle = s))}
            class={chip(cjkStyle === s)}
          >
            {t(CJK_STYLE_LABELS[s])}
          </button>
        {/each}
      {:else}
        {#each FONT_CATEGORIES as c (c.id)}
          <button
            type="button"
            onclick={() => filter(() => (category = c.id))}
            class={chip(category === c.id)}
          >
            {t(c.label)}
          </button>
        {/each}
      {/if}
    </div>
    <select
      value={script}
      onchange={(e) => {
        const next = e.currentTarget.value
        filter(() => {
          script = next
          if (!isCjkScript(next)) cjkStyle = 'all'
        })
      }}
      aria-label={t('Filter by script')}
      class="mt-2 w-full cursor-pointer rounded-md border border-ink-200 bg-surface px-1.5 py-1 text-xs text-ink-600 outline-none hover:border-ink-300 focus:border-brand-400"
    >
      {#each SCRIPT_FILTERS as s (s.id)}
        <option value={s.id}>{t(s.label)}</option>
      {/each}
    </select>
  </div>

  <div
    bind:this={list}
    class="oab-scroll overflow-y-auto"
    style:height="{LIST_HEIGHT}px"
    onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}
  >
    <div style:height="{items.length * ROW_HEIGHT}px" style:position="relative">
      {#each visible as f, i (f.f)}
        {@const cjk = supportsCjk(f)}
        <button
          type="button"
          onclick={() => {
            void ensureFont(f.f)
            onPick(f.f)
          }}
          class="absolute left-0 flex w-full items-center justify-between px-3 text-left hover:bg-brand-50 {f.f ===
          value
            ? 'bg-brand-50'
            : ''}"
          style:top="{(start + i) * ROW_HEIGHT}px"
          style:height="{ROW_HEIGHT}px"
        >
          <span
            class="truncate text-[15px] text-ink-800"
            style:font-family={previewable(f.f) ? `'${f.f}', sans-serif` : undefined}
          >
            {f.f}
          </span>
          <span class="flex shrink-0 items-center gap-1.5">
            {#if cjk}
              <span
                class="text-[14px] text-ink-500"
                style:font-family={previewable(f.f) ? `'${f.f}', sans-serif` : undefined}
              >
                {cjkSample(f)}
              </span>
            {/if}
            {#if f.f === value}<Icon icon={Check} size={14} class="text-brand-600" />{/if}
          </span>
        </button>
      {/each}
      {#if items.length === 0}
        <div class="p-6 text-center text-sm text-ink-400">{t('No fonts match')}</div>
      {/if}
    </div>
  </div>
</div>
