<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The Batch convert page's formats map (docs/spec/conversions.md, 10.8): loaded when
  // "Which formats are supported?" first opens. The boxes are the shared format categories
  // (`mapGroups`), the choosing is the Help site's (`mountConvertMap`); a highlighted
  // target sets the converter's target once files are listed (it draws only their formats);
  // before that it is chosen like any other format.
  import { categoryOf, type ConversionCategory } from '@gladoffice/platform/conversions'
  import { canonical, mapGroups } from '@gladoffice/platform/format-categories'
  import { mountConvertMap, type ConvertMap } from '@gladoffice/ui/convert-map-core'
  import { routeToBoxes } from '@gladoffice/ui/convert-map-route'
  import { listedPairs, tablePairs } from '../convert-map'
  import { extensionOf, type Listed } from '../convert-plan'
  import { t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import type { ShellKey } from '../i18n/en'

  let {
    files,
    onTarget,
  }: {
    files: readonly Listed[]
    /** a highlighted target was clicked: its written extension and its source's category */
    onTarget: (ext: string, category: ConversionCategory | undefined) => void
  } = $props()

  /** shown at once; the other categories are behind More categories */
  const COMMON = ['document', 'spreadsheet', 'presentation', 'pdf', 'picture']

  const listed = $derived(files.some((entry) => entry.category))
  const pairs = $derived(listed ? listedPairs(files) : tablePairs())
  const groups = $derived(mapGroups(pairs))
  // listed files draw a small map: every box shows
  const shown = $derived(groups.filter((g) => listed || COMMON.includes(g.category)))
  const more = $derived(groups.filter((g) => !listed && !COMMON.includes(g.category)))
  const sources = $derived(new Set(pairs.map((p) => p.from)))
  const targetsOf = (ext: string) => pairs.filter((p) => p.from === ext).map((p) => p.to)

  let chosen = $state<string | null>(null)
  let live = $state('')
  let mapEl = $state<HTMLElement>()
  let moreEl = $state<HTMLDetailsElement>()
  /** "More categories" was opened to show a choice's targets, and closes again on reset */
  let openedForChoice = false
  /** no arrow shorter than this, edge to edge (conversions.md 10.8): the highlight says it */
  const MIN_ARROW = 48
  let core: ConvertMap | undefined
  const lit = $derived(new Set(chosen ? targetsOf(chosen) : []))

  const catName = (category: string) => t(`convertMapCat_${category}` as ShellKey)
  const upper = (ext: string) => ext.toUpperCase()

  /** a highlighted target, clicked on the map or in the phone list */
  function follow(to: string): void {
    if (listed) setTarget(to)
    else core?.choose(to, false)
  }

  function setTarget(to: string): void {
    const from = chosen
    const pair = from && pairs.find((p) => p.from === from && p.to === to)
    if (!pair) return
    const own = files.find(
      (entry) => entry.category && canonical(extensionOf(entry.file.name)) === from,
    )
    onTarget(pair.ext, own?.category ?? categoryOf(`f.${from}`))
  }

  $effect(() => {
    void groups
    const map = mapEl!
    const mounted = mountConvertMap({
      map,
      narrow: matchMedia('(max-width: 600px)'),
      tint: false,
      minLength: MIN_ARROW,
      // one arrow per target box, routed through the gutters
      route: routeToBoxes,
      targets: (ext) => targetsOf(ext),
      twoWay: (from, to) => pairs.some((p) => p.from === to && p.to === from),
      // with files listed, a highlighted target sets the converter instead of being chosen;
      // with none there is no converter target to set, so it is chosen like any format
      pick: (ext) => {
        if (!listed || !lit.has(ext)) return false
        setTarget(ext)
        return true
      },
      onChoose: (ext) => {
        chosen = ext
        // every target visible: open "More categories" when one is folded in it (before the
        // core draws its arrows)
        const folded = new Set(more.flatMap((g) => g.formats.map((f) => f.ext)))
        if (moreEl && !moreEl.open && [ext, ...targetsOf(ext)].some((to) => folded.has(to))) {
          moreEl.open = true
          openedForChoice = true
        }
        live = t('convertMapTargets', {
          format: upper(ext),
          list: targetsOf(ext).map(upper).join(', '),
        })
      },
      onClear: () => {
        chosen = null
        live = ''
        if (openedForChoice && moreEl) moreEl.open = false
        openedForChoice = false
      },
    })
    core = mounted
    return () => {
      mounted.clear(true)
      mounted.destroy()
    }
  })

  function keydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !chosen) return
    const ext = chosen
    core?.clear(false)
    mapEl?.querySelector<HTMLElement>(`button[data-ext="${ext}"]`)?.focus()
  }

  // a click on the map's empty space clears the choice
  function clickEmpty(event: MouseEvent): void {
    if (!(event.target as Element).closest('button, summary')) core?.clear(false)
  }
</script>

<svelte:window onkeydown={keydown} />

{#snippet box(group: (typeof groups)[number])}
  <div class="cmap-box" role="group" aria-labelledby="cmap-{group.category}">
    <h3 id="cmap-{group.category}">{catName(group.category)}</h3>
    <ul>
      {#each group.formats as format (format.ext)}
        <li class="cmap-node" data-ext={format.ext}>
          <button
            type="button"
            data-ext={format.ext}
            aria-pressed="false"
            disabled={!sources.has(format.ext) && !lit.has(format.ext) && chosen !== format.ext}
            aria-label={listed && lit.has(format.ext)
              ? t('convertMapSetTarget', { format: upper(format.ext) })
              : undefined}>.{format.ext}</button
          >
        </li>
      {/each}
    </ul>
  </div>
{/snippet}

<div class="convert-map" role="presentation" onclick={clickEmpty}>
  <div class="cmap" bind:this={mapEl}>
    <svg class="cmap-arrows" aria-hidden="true" focusable="false">
      <defs>
        <marker
          id="cmap-head"
          viewBox="0 0 10 10"
          refX="7"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0 0 10 5 0 10z" fill="currentColor"></path>
        </marker>
      </defs>
    </svg>
    {#each shown as group (group.category)}
      {@render box(group)}
    {/each}
    {#if more.length}
      <details
        class="cmap-more"
        data-convert-map-more
        bind:this={moreEl}
        ontoggle={() => core?.draw()}
      >
        <summary>{t('convertMapMore')}</summary>
        <div class="cmap-more-boxes">
          {#each more as group (group.category)}
            {@render box(group)}
          {/each}
        </div>
      </details>
    {/if}
  </div>
  {#if chosen && lit.size}
    <div class="cmap-list" data-convert-map-list>
      <h3>{t('convertMapConvertsTo')}</h3>
      <ul>
        {#each [...lit] as to (to)}
          <li>
            <button
              type="button"
              aria-label={listed ? t('convertMapSetTarget', { format: upper(to) }) : undefined}
              onclick={() => follow(to)}>.{to}</button
            >
          </li>
        {/each}
      </ul>
    </div>
  {/if}
  <p class="cmap-live" role="status" aria-live="polite">{live}</p>
</div>

<style>
  .convert-map {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-block: 12px 4px;
  }
  .cmap {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    /* wide gutters: the arrows run in them, clear of the box borders */
    gap: 24px;
  }
  .cmap-arrows {
    position: absolute;
    inset: 0;
    z-index: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    color: var(--accent);
    pointer-events: none;
  }
  .cmap-arrows :global(path.a) {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
  }
  .cmap-box {
    position: relative;
    z-index: 1;
    flex: 1 1 200px;
    min-width: 0;
    padding: 8px 10px 10px;
    border: 1px dashed var(--border-strong);
    border-radius: var(--radius-lg);
  }
  /* the page's background behind a heading, so an arrow never crosses its label */
  h3 {
    width: fit-content;
    margin: 0 0 6px;
    padding-inline: 2px;
    background: var(--gladoffice-home);
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: 600;
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  button {
    min-height: 28px;
    padding: 2px 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }
  button:hover:not(:disabled) {
    border-color: var(--border-hover);
    background: var(--bg-hover-subtle);
  }
  button:disabled {
    color: var(--text-secondary);
  }
  button:focus-visible,
  summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  /* a chosen format: dimmed chips stay opaque, so an arrow never shows through one */
  .cmap:global([data-sel]) :global(.cmap-node:not(.is-src, .is-to) button) {
    border-color: var(--border-subtle);
    color: var(--text-tertiary);
  }
  .cmap :global(.is-src button) {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--surface);
  }
  .cmap :global(.is-to button) {
    border-color: var(--accent);
    background: var(--accent-soft);
    box-shadow: 0 0 0 1px var(--accent);
    color: var(--text);
  }
  .cmap-more {
    position: relative;
    z-index: 1;
    flex-basis: 100%;
  }
  summary {
    color: var(--text-secondary);
    cursor: pointer;
  }
  .cmap-more-boxes {
    display: flex;
    flex-wrap: wrap;
    gap: 24px;
    margin-top: 16px;
  }
  .cmap-list {
    display: none;
  }
  .cmap-list button {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .cmap-live {
    margin: 0;
    color: var(--text-secondary);
  }
  .cmap-live:empty {
    display: none;
  }
  /* a phone: no arrows; the chosen format's targets are listed under the boxes */
  @media (max-width: 600px) {
    .cmap-arrows {
      display: none;
    }
    .cmap-list {
      display: block;
    }
    .cmap-box {
      flex-basis: 100%;
    }
  }
  @media (pointer: coarse) {
    button {
      min-height: 44px;
    }
  }
</style>
