<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The SVG assets picker (docs/spec/svg-editor.md, SVG assets): a searchable grid of
  // thumbnails with names and tags, shared by the artboard editors, Docs and the shell. The
  // manifest, the library's index and the thumbnails load when it mounts, never before; the
  // host passes its strings. With library assets, a Style and a Category select filter
  // together with the search (svg-asset-library.md, Import into the library).
  import {
    SVG_ASSET_CATEGORIES,
    SVG_ASSET_STYLES,
    loadSvgAssets,
    searchSvgAssets,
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
    onpick: (asset: SvgAsset) => void
  }
  let { lang, labels, busy = null, onpick }: Props = $props()

  let assets = $state.raw<SvgAsset[] | null>(null)
  let failed = $state(false)
  let query = $state('')
  let style = $state<SvgAssetStyle | ''>('')
  let category = $state<SvgAssetCategory | ''>('')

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

  const hasLibrary = $derived(!!assets?.some((asset) => asset.library))
  const shown = $derived(
    assets
      ? searchSvgAssets(assets, query).filter(
          (asset) =>
            (!style || asset.style === style) && (!category || asset.category === category),
        )
      : [],
  )
</script>

<div class="svg-assets" data-svg-assets aria-busy={!!busy || (!assets && !failed)}>
  <input
    class="search"
    type="search"
    placeholder={labels.search}
    aria-label={labels.search}
    bind:value={query}
    data-svg-assets-search
  />
  {#if hasLibrary}
    <div class="filters">
      <select
        aria-label={labels.style}
        title={labels.style}
        bind:value={style}
        data-svg-assets-style
      >
        <option value="">{labels.allStyles}</option>
        {#each SVG_ASSET_STYLES as id (id)}
          <option value={id}>{labels.styles[id]}</option>
        {/each}
      </select>
      <select
        aria-label={labels.categoriesTitle}
        title={labels.categoriesTitle}
        bind:value={category}
        data-svg-assets-category
      >
        <option value="">{labels.all}</option>
        {#each SVG_ASSET_CATEGORIES as id (id)}
          <option value={id}>{labels.categories[id]}</option>
        {/each}
      </select>
    </div>
  {/if}
  {#if failed}
    <p class="note">{labels.failed}</p>
  {:else if !assets}
    <p class="note">{labels.loading}</p>
  {:else if !shown.length}
    <p class="note">{labels.empty}</p>
  {:else}
    <ul class="grid">
      {#each shown as asset (asset.id)}
        <li>
          <button
            type="button"
            class="tile"
            title={`${asset.name}\n${asset.tags.join(', ')}`}
            data-svg-asset={asset.id}
            data-animated={asset.animated ? '' : undefined}
            disabled={!!busy}
            aria-busy={busy === asset.id}
            onclick={() => onpick(asset)}
          >
            <img src={asset.thumb} alt="" loading="lazy" draggable="false" />
            <span class="name">{asset.name}</span>
            <span class="tags">{asset.tags.join(', ')}</span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .svg-assets {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-family: var(--font-ui);
    color: var(--color-text-primary);
  }
  .search {
    height: 32px;
    padding: 0 8px;
    border: 1px solid var(--color-border-default);
    border-radius: 6px;
    background: var(--bg-content);
    color: var(--color-text-primary);
    font: inherit;
    font-size: 13px;
  }
  .filters {
    display: flex;
    gap: 8px;
  }
  .filters select {
    flex: 1 1 0;
    min-width: 0;
    height: 28px;
    padding: 0 4px;
    border: 1px solid var(--color-border-default);
    border-radius: 6px;
    background: var(--bg-content);
    color: var(--color-text-primary);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }
  .note {
    margin: 8px 0;
    font-size: 12px;
    color: var(--color-text-secondary);
    text-align: center;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .tile {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    padding: 4px;
    border: 1px solid var(--color-border-default);
    border-radius: 8px;
    background: var(--bg-content);
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .tile:hover:not(:disabled) {
    border-color: var(--color-border-brand);
    background: var(--bg-hover);
  }
  .tile[aria-busy='true'] {
    cursor: wait;
  }
  img {
    width: 100%;
    aspect-ratio: 4 / 3;
    object-fit: contain;
    border-radius: 4px;
  }
  .name,
  .tags {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .name {
    font-size: 12px;
    font-weight: 600;
  }
  .tags {
    font-size: 11px;
    color: var(--color-text-tertiary);
  }
</style>
