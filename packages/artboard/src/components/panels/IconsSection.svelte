<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script module lang="ts">
  import type { IconNode } from 'lucide'

  type IconMap = Record<string, IconNode>

  /**
   * The full icon set (plain data from the framework-free `lucide` package) is
   * its own lazily loaded chunk, fetched only when this section first opens.
   * It comes from lucide's all-icons module, not the package entry: the toolbar imports
   * single icons from the entry, which would keep the whole set in the main chunk.
   * Aliases point at the same arrays, so they are folded away.
   */
  let iconsPromise: Promise<IconMap> | null = null
  function loadIcons(): Promise<IconMap> {
    // @ts-expect-error lucide publishes no types for this module (each export is an icon)
    iconsPromise ??= import('lucide/dist/esm/iconsAndAliases.mjs').then((m) => {
      const seen = new Set<unknown>()
      const out: IconMap = {}
      for (const [name, node] of Object.entries(m as IconMap)) {
        if (seen.has(node)) continue
        seen.add(node)
        out[name] = node
      }
      return out
    })
    return iconsPromise
  }
</script>

<script lang="ts">
  import { QrCode, Search } from 'lucide'
  import { t } from '../../i18n'
  import { createIconImage, createQrImage } from '../../utils/generated'
  import { designScale, insertElements } from '../actions'
  import Icon from '../ui/Icon.svelte'
  import { FEATURED_ICONS } from './featuredIcons'

  const MAX_RESULTS = 120

  const escapeAttr = (v: string | number) =>
    String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

  /** SVG markup of an icon's inner elements */
  const iconMarkup = (node: IconNode) =>
    node
      .map(
        ([tag, attrs]) =>
          `<${tag} ${Object.entries(attrs)
            .map(([k, v]) => `${k}="${escapeAttr(v ?? '')}"`)
            .join(' ')}/>`,
      )
      .join('')

  /** "ArrowUpRight" → "arrow up right" for display and search */
  const words = (name: string) => name.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase()

  let icons = $state.raw<IconMap | null>(null)
  let query = $state('')
  let expanded = $state(false)

  $effect(() => {
    let alive = true
    loadIcons().then((m) => {
      if (alive) icons = m
    })
    return () => {
      alive = false
    }
  })

  const names = $derived.by(() => {
    if (!icons) return []
    const q = query.trim().toLowerCase()
    if (!q) return FEATURED_ICONS.filter((n) => icons![n]).slice(0, expanded ? undefined : 18)
    const hits = Object.keys(icons).filter(
      (n) => words(n).includes(q) || n.toLowerCase().includes(q.replace(/\s+/g, '')),
    )
    // names that start with the query first
    hits.sort((a, b) => Number(!words(a).startsWith(q)) - Number(!words(b).startsWith(q)))
    return hits.slice(0, MAX_RESULTS)
  })

  const insertIcon = (name: string) => {
    const node = icons?.[name]
    if (!node) return
    const size = Math.round(160 * designScale())
    insertElements([
      createIconImage(
        { name: words(name), markup: iconMarkup(node), color: '#1f232d', strokeWidth: 2 },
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
        placeholder={t('Search 1,600+ icons (English)')}
        class="w-full bg-transparent outline-none placeholder:text-ink-400"
      />
    </label>
  </div>
  {#if !icons}
    <div class={EMPTY}>{t('Loading icons…')}</div>
  {:else if names.length === 0}
    <div class={EMPTY}>{t('No icons found')}</div>
  {:else}
    <div class="grid grid-cols-6 gap-0.5 px-3 pt-2">
      {#each names as name (name)}
        <button
          type="button"
          title={words(name)}
          aria-label={words(name)}
          onclick={() => insertIcon(name)}
          class="flex aspect-square items-center justify-center rounded-lg text-ink-600 transition-colors hover:bg-brand-50 hover:text-brand-600"
        >
          <Icon icon={icons[name]} size={20} strokeWidth={1.75} />
        </button>
      {/each}
    </div>
  {/if}
  {#if icons && !query.trim() && !expanded}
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
