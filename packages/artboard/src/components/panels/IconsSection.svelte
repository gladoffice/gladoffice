<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script module lang="ts">
  import type { IconLibrary, IconWeight } from '../../types'

  /** the library and weight chosen for inserting, kept while the editor is open */
  const choice = $state<{ library: IconLibrary; weight: IconWeight }>({
    library: 'lucide',
    weight: 'regular',
  })
</script>

<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { QrCode, Search } from 'lucide'
  import { t } from '../../i18n'
  import { ICON_WEIGHTS } from '../../types'
  import {
    ICON_WEIGHT_LABELS,
    iconMarkup,
    loadLucide,
    loadPhosphor,
    lucideMarkup,
    phosphorMarkup,
    type LucideIcons,
  } from '../../icons/library'
  import { createIconImage, createQrImage, paintAccent } from '../../utils/generated'
  import { designScale, insertElements } from '../actions'
  import Icon from '../ui/Icon.svelte'
  import { FEATURED_ICONS } from './featuredIcons'

  const MAX_RESULTS = 120

  /** "ArrowUpRight", "arrow-up-right" → "arrow up right" for display and search */
  const words = (name: string) =>
    name
      .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
      .replace(/-/g, ' ')
      .toLowerCase()
  /** "CircleCheck" → "circle-check" (Phosphor's names) */
  const kebab = (name: string) => words(name).replace(/ /g, '-')

  let lucide = $state.raw<LucideIcons | null>(null)
  /** Phosphor's icons of the chosen weight: name → SVG */
  let phosphor = $state.raw<{ weight: IconWeight; icons: Map<string, string> } | null>(null)
  let query = $state('')
  let expanded = $state(false)

  $effect(() => {
    let alive = true
    const { library, weight } = choice
    if (library === 'lucide')
      loadLucide().then((m) => {
        if (alive) lucide = m
      })
    else
      loadPhosphor(weight).then((icons) => {
        if (alive) phosphor = { weight, icons }
      })
    return () => {
      alive = false
    }
  })

  /** every name of the chosen set, or null while it loads */
  const all = $derived.by((): string[] | null => {
    if (choice.library === 'lucide') return lucide ? Object.keys(lucide) : null
    return phosphor?.weight === choice.weight ? [...phosphor.icons.keys()] : null
  })

  const names = $derived.by(() => {
    if (!all) return []
    const q = query.trim().toLowerCase()
    if (!q) {
      const have = new Set(all)
      const featured = FEATURED_ICONS.map((n) => (choice.library === 'lucide' ? n : kebab(n)))
      return featured.filter((n) => have.has(n)).slice(0, expanded ? undefined : 18)
    }
    const hits = all.filter(
      (n) =>
        words(n).includes(q) || n.toLowerCase().replace(/-/g, '').includes(q.replace(/\s+/g, '')),
    )
    // names that start with the query first
    hits.sort((a, b) => Number(!words(a).startsWith(q)) - Number(!words(b).startsWith(q)))
    return hits.slice(0, MAX_RESULTS)
  })

  /** a Phosphor icon drawn in the panel: the duotone layer at 0.2 */
  const preview = (name: string) =>
    paintAccent(phosphorMarkup(phosphor!.icons.get(name)!).markup, 'currentColor')

  const insertIcon = async (name: string) => {
    const size = Math.round(160 * designScale())
    const base = { name: words(name), color: '#1f232d', strokeWidth: 2 }
    if (choice.library === 'lucide') {
      const node = lucide?.[name]
      if (!node) return
      insertElements([
        createIconImage({ ...base, markup: lucideMarkup(node) }, { width: size, height: size }),
      ])
      return
    }
    const { weight } = choice
    const geometry = await iconMarkup('phosphor', name, weight)
    if (!geometry) return
    insertElements([
      createIconImage(
        { ...base, library: 'phosphor', weight, ...geometry },
        { width: size, height: size },
      ),
    ])
  }

  const insertQr = () => {
    const size = Math.round(240 * designScale())
    insertElements([
      createQrImage(
        { text: 'https://gladoffice.com', color: '#1f232d', background: '#ffffff' },
        { width: size, height: size },
      ),
    ])
  }

  const SELECT =
    'min-w-0 rounded-lg border border-ink-200 bg-surface px-1.5 py-1 text-xs text-ink-700 outline-none focus:border-brand-400'
  const LABEL = 'px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-400'
  const EMPTY = 'px-3 py-6 text-center text-xs text-ink-400'
</script>

<div>
  <div class="{LABEL} pt-3">{t('Icons')}</div>
  <div class="px-3">
    <label
      class="flex items-center gap-2 rounded-lg border border-ink-200 bg-surface px-2.5 py-1.5 text-xs text-ink-700 focus-within:border-brand-400"
    >
      <Icon icon={Search} size={14} class="shrink-0 text-ink-400" />
      <input
        bind:value={query}
        placeholder={choice.library === 'lucide'
          ? t('Search 1,600+ icons (English)')
          : t('Search 1,500+ icons (English)')}
        class="w-full bg-transparent outline-none placeholder:text-ink-400"
      />
    </label>
    <div class="mt-1.5 grid grid-cols-2 gap-1.5">
      <select bind:value={choice.library} aria-label={t('Icon set')} class={SELECT}>
        <option value="lucide">{t('Lucide')}</option>
        <option value="phosphor">{t('Phosphor')}</option>
      </select>
      {#if choice.library === 'phosphor'}
        <select bind:value={choice.weight} aria-label={t('Icon weight')} class={SELECT}>
          {#each ICON_WEIGHTS as weight (weight)}
            <option value={weight}>{t(ICON_WEIGHT_LABELS[weight])}</option>
          {/each}
        </select>
      {/if}
    </div>
  </div>
  {#if !all}
    <div class={EMPTY}>{t('Loading icons…')}</div>
  {:else if names.length === 0}
    <div class={EMPTY}>{t('No icons found')}</div>
  {:else}
    <div
      class="grid grid-cols-[repeat(auto-fill,minmax(40px,1fr))] gap-0.5 px-3 pt-2"
      data-icon-set={choice.library}
    >
      {#each names as name (name)}
        <button
          type="button"
          title={words(name)}
          aria-label={words(name)}
          onclick={() => insertIcon(name)}
          class="flex aspect-square items-center justify-center rounded-lg text-ink-600 transition-colors hover:bg-brand-50 hover:text-brand-600"
        >
          {#if choice.library === 'lucide' && lucide?.[name]}
            <Icon icon={lucide[name]} size={20} strokeWidth={1.75} />
          {:else if phosphor?.icons.has(name)}
            <svg width="20" height="20" viewBox="0 0 256 256" aria-hidden="true"
              >{@html trustedHtml(preview(name))}</svg
            >
          {/if}
        </button>
      {/each}
    </div>
  {/if}
  {#if all && !query.trim() && !expanded}
    <div class="px-3 pt-1">
      <button
        type="button"
        onclick={() => (expanded = true)}
        class="w-full rounded-lg py-1 text-[11px] font-semibold text-brand-600 hover:bg-brand-50"
      >
        {t('Show more icons')}
      </button>
    </div>
  {/if}
  <div class="{LABEL} pt-4">{t('QR code')}</div>
  <div class="px-3">
    <button
      type="button"
      onclick={insertQr}
      class="flex w-full items-center gap-2.5 rounded-xl border border-ink-200 p-2.5 text-left transition-colors hover:border-brand-400 hover:bg-brand-50/40"
    >
      <Icon icon={QrCode} size={22} class="shrink-0 text-ink-700" />
      <span>
        <span class="block text-xs font-semibold text-ink-800">{t('Add a QR code')}</span>
        <span class="block text-[11px] text-ink-400">
          {t('Links to any website — edit the link in the toolbar')}
        </span>
      </span>
    </button>
  </div>
</div>
