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
</script>

<div>
  <div class="label first">{t('Icons')}</div>
  <div class="inset">
    <label class="search">
      <Icon icon={Search} size={14} class="search-icon" />
      <input
        bind:value={query}
        placeholder={choice.library === 'lucide'
          ? t('Search 1,600+ icons (English)')
          : t('Search 1,500+ icons (English)')}
        class="search-input"
      />
    </label>
    <div class="choices">
      <select bind:value={choice.library} aria-label={t('Icon set')} class="select">
        <option value="lucide">{t('Lucide')}</option>
        <option value="phosphor">{t('Phosphor')}</option>
      </select>
      {#if choice.library === 'phosphor'}
        <select bind:value={choice.weight} aria-label={t('Icon weight')} class="select">
          {#each ICON_WEIGHTS as weight (weight)}
            <option value={weight}>{t(ICON_WEIGHT_LABELS[weight])}</option>
          {/each}
        </select>
      {/if}
    </div>
  </div>
  {#if !all}
    <div class="empty">{t('Loading icons…')}</div>
  {:else if names.length === 0}
    <div class="empty">{t('No icons found')}</div>
  {:else}
    <div class="icons" data-icon-set={choice.library}>
      {#each names as name (name)}
        <button
          type="button"
          title={words(name)}
          aria-label={words(name)}
          onclick={() => insertIcon(name)}
          class="icon-cell"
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
    <div class="show-all">
      <button type="button" onclick={() => (expanded = true)} class="show-all-button">
        {t('Show more icons')}
      </button>
    </div>
  {/if}
  <div class="label qr-label">{t('QR code')}</div>
  <div class="inset">
    <button type="button" onclick={insertQr} class="qr">
      <Icon icon={QrCode} size={22} class="qr-icon" />
      <span>
        <span class="qr-title">{t('Add a QR code')}</span>
        <span class="qr-note">
          {t('Links to any website — edit the link in the toolbar')}
        </span>
      </span>
    </button>
  </div>
</div>

<style>
  .label.first {
    padding-top: 0.75rem;
  }

  .inset {
    padding-inline: 0.75rem;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.625rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
  }

  .search:focus-within {
    border-color: var(--color-brand-400);
  }

  .search :global(.search-icon) {
    flex-shrink: 0;
    color: var(--color-ink-400);
  }

  .search-input {
    width: 100%;
    background-color: transparent;
    outline-style: none;
  }

  .search-input::placeholder {
    color: var(--color-ink-400);
  }

  .choices {
    margin-top: 0.375rem;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .icons {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(40px, 1fr));
    gap: 0.125rem;
    padding-inline: 0.75rem;
    padding-top: 0.5rem;
  }

  .icon-cell {
    display: flex;
    aspect-ratio: 1 / 1;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .icon-cell:hover {
      color: var(--color-brand-600);
      background-color: var(--color-brand-50);
    }
  }

  .show-all {
    padding-inline: 0.75rem;
    padding-top: 0.25rem;
  }

  .show-all-button {
    width: 100%;
    border-radius: 0.5rem;
    padding-block: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .show-all-button:hover {
      background-color: var(--color-brand-50);
    }
  }

  .label.qr-label {
    padding-top: 1rem;
  }

  .qr {
    display: flex;
    width: 100%;
    align-items: center;
    gap: 0.625rem;
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding: 0.625rem;
    text-align: left;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .qr:hover {
      border-color: var(--color-brand-400);
      background-color: color-mix(in oklab, var(--color-brand-50) 40%, transparent);
    }
  }

  .qr :global(.qr-icon) {
    flex-shrink: 0;
    color: var(--color-ink-700);
  }

  .qr-title {
    display: block;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .qr-note {
    display: block;
    font-size: 11px;
    color: var(--color-ink-400);
  }

  .label {
    padding-inline: 0.75rem;
    padding-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .select {
    min-width: 0;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
    outline-style: none;
  }

  .select:focus {
    border-color: var(--color-brand-400);
  }

  .empty {
    padding-inline: 0.75rem;
    padding-block: 1.5rem;
    text-align: center;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }
</style>
