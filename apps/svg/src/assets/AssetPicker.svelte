<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The SVG assets picker (docs/spec/gallery-frame.md, The SVG assets picker): the template
  // gallery's frame with the eight categories and their counts as its rail, the search, a
  // Style select, a Color dropdown and an Animated or rigged toggle on top, and the tiles in the gallery's
  // grid, 60 at a time. Shared by the artboard editors, Docs and the shell; the host passes
  // its strings. The manifest and the library's index load when it mounts, never before; a
  // library tile shows its SVG from its bundle, and only the bundles of the tiles on show
  // load (svg-asset-library.md, 14).
  import { isColourName } from '@gladoffice/platform/picture-colours.mjs'
  import GalleryColorSelect from '@gladoffice/ui/svelte/GalleryColorSelect.svelte'
  import GalleryFilterSelect from '@gladoffice/ui/svelte/GalleryFilterSelect.svelte'
  import GalleryFilterToggle from '@gladoffice/ui/svelte/GalleryFilterToggle.svelte'
  import GalleryFrame from '@gladoffice/ui/svelte/GalleryFrame.svelte'
  import GalleryGrid from '@gladoffice/ui/svelte/GalleryGrid.svelte'
  import { watchQueryPositions, type QueryPositions } from '@gladoffice/platform/search-lexicon'
  import { untrack, type Snippet } from 'svelte'
  import {
    SVG_ASSET_CATEGORIES,
    SVG_ASSET_STYLES,
    filterSvgAssets,
    loadSvgAssetThumbs,
    loadSvgAssets,
    pixelTileScale,
    prepareSvgNames,
    type SvgAsset,
    type SvgAssetCategory,
    type SvgAssetStyle,
  } from '../samples'

  interface Props {
    /** the interface language */
    lang: string
    labels: {
      /** the heading while All is chosen */
      title: string
      search: string
      /** the search box's clear button */
      clear: string
      empty: string
      failed: string
      loading: string
      /** the rail's title, and its first entry */
      categoriesTitle: string
      all: string
      /** the toggle that keeps the animated or rigged assets */
      moving: string
      /** the status line: how many assets are shown */
      count: (count: number) => string
      /** the Style select's label and its first option */
      style: string
      allStyles: string
      styles: Record<SvgAssetStyle, string>
      categories: Record<SvgAssetCategory, string>
    }
    /** the asset being placed: its tile shows busy and the others wait */
    busy?: string | null
    /** a narrow place (a side panel, a ribbon dropdown): the categories as chips */
    compact?: boolean
    onpick: (asset: SvgAsset) => void
    /** the first category (the library's address, docs/spec/libraries.md, 1); later changes are followed */
    category?: string
    /** the first search words; later changes are followed */
    query?: string
    /** the first Color filter choice (the address's `color`); later changes are followed */
    color?: string
    /** each rail entry's address: the entries become links */
    href?: (category: string | undefined) => string
    /** the user changed the category, the search or the colour */
    onView?: (view: { category?: string; query: string; color?: string }) => void
    /** the host's control at the right of the heading (the shell's mode dropdown) */
    headingAside?: Snippet
  }
  let {
    lang,
    labels,
    busy = null,
    compact = false,
    onpick,
    category: wantedCategory,
    query: wantedQuery,
    color: wantedColour,
    href,
    onView,
    headingAside,
  }: Props = $props()

  /** a category id of the library's, or All for anything else */
  const known = (id: string | undefined) =>
    SVG_ASSET_CATEGORIES.includes(id as SvgAssetCategory) ? (id as SvgAssetCategory) : undefined

  /** tiles added each time the grid nears the viewport */
  const PAGE = 60

  let assets = $state.raw<SvgAsset[] | null>(null)
  let failed = $state(false)
  let query = $state(untrack(() => wantedQuery ?? ''))
  let style = $state<SvgAssetStyle | ''>('')
  let category = $state<SvgAssetCategory | undefined>(untrack(() => known(wantedCategory)))
  let moving = $state(false)
  /** a colour name of the libraries', or '' (Any color) for anything else */
  const knownColour = (id: string | undefined) => (isColourName(id) ? id : '')
  let colour = $state(untrack(() => knownColour(wantedColour)))

  // the host's category, search and colour follow its address (a link, Back)
  $effect(() => {
    const next = knownColour(wantedColour)
    untrack(() => {
      if (next !== colour) colour = next
    })
  })
  $effect(() => {
    const next = known(wantedCategory)
    untrack(() => {
      if (next !== category) category = next
    })
  })
  $effect(() => {
    const next = wantedQuery ?? ''
    untrack(() => {
      // the host may tidy the words (spaces): only other words replace the box's
      if (next.trim() !== query.trim()) query = next
    })
  })
  const report = () =>
    onView?.({ ...(category ? { category } : {}), query, ...(colour ? { color: colour } : {}) })

  $effect(() => {
    let alive = true
    failed = false
    loadSvgAssets(lang)
      .then((list) => {
        if (alive) assets = list
      })
      .catch(() => {
        if (alive) failed = true
      })
    return () => {
      alive = false
    }
  })

  // a word of any language, through the lexicon (docs/spec/libraries.md, 9)
  let expanded = $state.raw<{ query: string; positions: QueryPositions } | null>(null)
  $effect(() => watchQueryPositions(query, lang, (found) => (expanded = found)))
  const positions = $derived(expanded?.query === query ? expanded.positions : undefined)

  // the names index, built in slices on the first search (libraries.md, 10); the results
  // take the names' order once it is in
  let named = $state.raw<readonly SvgAsset[] | null>(null)
  $effect(() => {
    const list = assets
    if (!list || !query.trim() || named === list) return
    let alive = true
    void prepareSvgNames(list).then(() => {
      if (alive) named = list
    })
    return () => {
      alive = false
    }
  })

  const hasStyles = $derived(!!assets?.some((asset) => asset.style))
  const result = $derived.by(() => {
    void named
    return assets
      ? filterSvgAssets(assets, { query, category, style, moving, colour, positions, lang })
      : null
  })
  // a new result list starts again with its first page
  let shown = $derived.by(() => {
    void result
    return PAGE
  })
  const categories = $derived(
    SVG_ASSET_CATEGORIES.map((id) => ({
      id,
      label: labels.categories[id],
      count: result?.counts[id],
    })),
  )
  // only the styles some asset has (a set style before its first batch has none)
  const styleOptions = $derived([
    { value: '', label: labels.allStyles },
    ...SVG_ASSET_STYLES.filter((id) => assets?.some((asset) => asset.style === id)).map((id) => ({
      value: id,
      label: labels.styles[id],
    })),
  ])

  /** the library tiles' pictures by id, as their bundles load */
  let thumbs = $state.raw<Record<string, string>>({})
  const visible = $derived(result ? result.shown.slice(0, shown) : [])
  $effect(() => {
    // the tiles on show that still miss their picture: only their bundles load
    const known = untrack(() => thumbs)
    const missing = visible.filter((asset) => asset.bundle && !known[asset.id])
    if (missing.length)
      void loadSvgAssetThumbs(missing).then((found) => (thumbs = { ...thumbs, ...found }))
  })

  /**
   * A pixel asset's picture at the largest whole scale that fits its tile, centred
   * (svg-asset-library.md, 15 Hosts), following the tile's size
   */
  const pixelFit = (asset: SvgAsset) => (img: HTMLImageElement) => {
    const box = img.parentElement!
    const fit = () => {
      const k = pixelTileScale(asset, box.clientWidth, box.clientHeight)
      img.style.width = `${asset.width * k}px`
      img.style.height = `${asset.height * k}px`
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(fit)
    watch.observe(box)
    return () => watch.disconnect()
  }

  function pick(asset: SvgAsset) {
    if (!busy) onpick(asset)
  }
</script>

<div class="svg-assets" data-svg-assets aria-busy={!!busy || (!assets && !failed)}>
  <GalleryFrame
    {categories}
    {category}
    onChoose={(id) => {
      category = known(id)
      report()
    }}
    {href}
    allCount={result?.total}
    {lang}
    {query}
    onQuery={(text) => {
      query = text
      report()
    }}
    heading={category ? labels.categories[category] : labels.title}
    {headingAside}
    labels={{
      categories: labels.categoriesTitle,
      all: labels.all,
      search: labels.search,
      clear: labels.clear,
    }}
    status={failed ? labels.failed : result ? labels.count(result.shown.length) : labels.loading}
    statusAttrs={{ 'data-svg-assets-status': '' }}
    searchAttrs={{ 'aria-label': labels.search, 'data-svg-assets-search': '' }}
    {compact}
  >
    {#snippet filterRow()}
      <div class="filters">
        {#if hasStyles}
          <span class="filter" data-svg-assets-style>
            <GalleryFilterSelect
              bind:value={() => style, (value) => (style = value as SvgAssetStyle | '')}
              options={styleOptions}
              label={labels.style}
            />
          </span>
        {/if}
        <span class="filter" data-svg-assets-colour>
          <GalleryColorSelect
            bind:value={
              () => colour,
              (value) => {
                colour = knownColour(value)
                report()
              }
            }
            {lang}
          />
        </span>
        <span class="filter" data-svg-assets-moving>
          <GalleryFilterToggle bind:checked={moving} label={labels.moving} />
        </span>
      </div>
    {/snippet}

    {#if result}
      {#if result.shown.length}
        <GalleryGrid
          minCard={140}
          hasMore={shown < result.shown.length}
          more={() => (shown += PAGE)}
        >
          {#each visible as asset (asset.id)}
            <button
              type="button"
              class="tile"
              title={asset.tags.length ? `${asset.name}\n${asset.tags.join(', ')}` : asset.name}
              data-svg-asset={asset.id}
              data-animated={asset.animated ? '' : undefined}
              disabled={!!busy}
              aria-busy={busy === asset.id}
              onclick={() => pick(asset)}
              onkeydown={(event) => {
                // Enter picks (the browser's own click on Enter is suppressed, so it runs once)
                if (event.key !== 'Enter') return
                event.preventDefault()
                pick(asset)
              }}
            >
              <span class="thumb" class:pixel={asset.style === 'pixel'}>
                {#if asset.style === 'pixel' && thumbs[asset.id]}
                  <img
                    src={thumbs[asset.id]}
                    alt=""
                    loading="lazy"
                    draggable="false"
                    data-pixel-tile
                    {@attach pixelFit(asset)}
                  />
                {:else if asset.thumb || thumbs[asset.id]}
                  <img
                    src={asset.thumb || thumbs[asset.id]}
                    alt=""
                    loading="lazy"
                    draggable="false"
                  />
                {/if}
              </span>
              <span class="name">{asset.name}</span>
            </button>
          {/each}
        </GalleryGrid>
      {:else}
        <p class="note">{labels.empty}</p>
      {/if}
    {/if}
  </GalleryFrame>
</div>

<style>
  /* the template gallery's card look: the artboard chrome tokens inside
     .gladoffice-artboard, the shell's elsewhere */
  .svg-assets {
    min-width: 0;
    color: var(--color-ink-900, var(--text-primary));
  }
  .filters {
    margin-top: 0.5rem;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .filter {
    display: contents;
  }
  .note {
    margin-top: 1.5rem;
    font-size: 0.875rem;
    color: var(--color-ink-500, var(--text-secondary));
    text-align: center;
  }
  .tile {
    display: block;
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .tile:focus-visible {
    outline-style: none;
  }
  .thumb {
    display: block;
    overflow: hidden;
    aspect-ratio: 4 / 3;
    border: 1px solid var(--color-ink-100, var(--border));
    border-radius: 0.75rem;
    background-color: var(--color-ink-50, var(--bg-hover-subtle));
    box-shadow:
      0 1px 3px 0 var(--ab-black-10, transparent),
      0 1px 2px -1px var(--ab-black-10, transparent);
    transition-property: box-shadow, translate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 200ms;
  }
  .tile:focus-visible .thumb {
    box-shadow: 0 0 0 2px var(--color-brand-500, var(--accent, var(--brand-wordmark)));
  }
  @media (hover: hover) {
    .tile:hover:not(:disabled) .thumb {
      box-shadow:
        0 10px 15px -3px var(--ab-black-10, transparent),
        0 4px 6px -4px var(--ab-black-10, transparent);
      translate: 0 -0.125rem;
    }
  }
  .tile[aria-busy='true'] .thumb {
    opacity: 0.6;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  /* a pixel asset at a whole scale, centred, its pixels square */
  .thumb.pixel {
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .thumb.pixel img {
    flex: none;
    object-fit: fill;
    image-rendering: pixelated;
  }
  .name {
    display: block;
    /* Arabic and Thai letters reach past the line: the box that cuts is 3 px taller, its
       margins as much smaller */
    margin-block: 0.1875rem -0.1875rem;
    padding: 0.1875rem 0.125rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    line-height: 1rem;
    font-weight: 500;
    color: var(--color-ink-800, var(--text-primary));
  }
</style>
