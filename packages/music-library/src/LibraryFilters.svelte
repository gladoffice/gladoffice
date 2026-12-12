<!-- SPDX-License-Identifier: Apache-2.0 -->
<script module lang="ts">
  /** facets chosen from a list in a popover; tempo, length and loops are inline chips */
  export const LISTED = ['mood', 'use', 'tag', 'instrument', 'place', 'author'] as const
  export type Listed = (typeof LISTED)[number]
</script>

<script lang="ts">
  // The music library's filter row and its chosen filters (MusicLibrary.svelte).
  import type { Params } from '@gladoffice/i18n'
  import { LENGTH_BANDS, TEMPO_BANDS, type Facet } from './facets'
  import { LIBRARY_SORTS, type LibrarySort } from './sort'
  import type { LibraryView } from './url'
  import type { LibraryKey } from './strings'

  type Value = Exclude<Facet, 'style' | 'collection'>
  /** the tag facet's button is Games: it lists the game scenes and genres */
  const facetKey = (facet: Listed): LibraryKey =>
    facet === 'tag' ? 'group_game' : `facet_${facet}`
  let {
    t,
    number,
    dialog,
    openFacet = $bindable(),
    sort,
    view,
    selection,
    filtered,
    href,
    follow,
    spaceClicks,
    facetKeydown,
    facetValues,
    valueLabel,
    toggle,
    isHuman,
    toggleAll,
    clearFilters,
  }: {
    t: (key: LibraryKey, params?: Params) => string
    number: Intl.NumberFormat
    dialog: HTMLDialogElement | undefined
    openFacet: Listed | 'sort' | null
    sort: LibrarySort
    view: LibraryView
    selection: Record<Value, string[]>
    filtered: boolean
    href: (next: LibraryView) => string
    follow: (event: MouseEvent, next: LibraryView) => boolean
    spaceClicks: (event: KeyboardEvent) => void
    facetKeydown: (event: KeyboardEvent, facet: Listed | 'sort') => void
    facetValues: (facet: Value) => { value: string; count: number }[]
    valueLabel: (facet: Value, value: string) => string
    toggle: (facet: Value, value: string) => void
    isHuman: (value: string) => boolean
    toggleAll: (facet: Value, values: string[]) => void
    clearFilters: () => void
  } = $props()

  /** the Author list's group buttons, Classical and AI, each over the values it lists */
  const authorGroups = (values: string[]) =>
    [
      { key: 'author_group_classical', values: values.filter(isHuman) },
      { key: 'author_group_ai', values: values.filter((value) => !isHuman(value)) },
    ] as const satisfies readonly { key: LibraryKey; values: string[] }[]
</script>

<div class="ml-filters" role="group" aria-label={t('filters')}>
  <div class="ml-facet" onkeydown={(event) => facetKeydown(event, 'sort')} role="presentation">
    <button
      type="button"
      class="ml-chip ml-facet-button"
      data-facet-button="sort"
      aria-expanded={openFacet === 'sort'}
      aria-haspopup="true"
      onclick={() => (openFacet = openFacet === 'sort' ? null : 'sort')}
      >{t('sortBy')}: {t(`sort_${sort}`)}<svg
        class="ml-caret"
        viewBox="0 0 16 16"
        aria-hidden="true"
        ><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" /></svg
      ></button
    >
    {#if openFacet === 'sort'}
      <div class="ml-popover" role="group" aria-label={t('sortBy')}>
        <div class="ml-popover-chips">
          {#each LIBRARY_SORTS as value (value)}
            <a
              class="ml-chip"
              href={href({ ...view, sort: value })}
              aria-current={sort === value ? 'page' : undefined}
              onkeydown={spaceClicks}
              onclick={(event) => {
                if (!follow(event, { ...view, sort: value })) return
                openFacet = null
                dialog?.querySelector<HTMLElement>('[data-facet-button="sort"]')?.focus()
              }}>{t(`sort_${value}`)}</a
            >
          {/each}
        </div>
      </div>
    {/if}
  </div>
  {#each LISTED as facet (facet)}
    {@const count = selection[facet].length}
    <div class="ml-facet" onkeydown={(event) => facetKeydown(event, facet)} role="presentation">
      <button
        type="button"
        class="ml-chip ml-facet-button"
        data-facet-button={facet}
        aria-expanded={openFacet === facet}
        aria-haspopup="true"
        aria-pressed={count > 0}
        onclick={() => (openFacet = openFacet === facet ? null : facet)}
        >{t(facetKey(facet))}{#if count}<span class="ml-badge">{number.format(count)}</span
          >{/if}<svg class="ml-caret" viewBox="0 0 16 16" aria-hidden="true"
          ><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" /></svg
        ></button
      >
      {#if openFacet === facet}
        <div class="ml-popover" role="group" aria-label={t(facetKey(facet))}>
          {#if facet === 'author'}
            <div class="ml-popover-chips ml-author-groups">
              {#each authorGroups(facetValues(facet).map(({ value }) => value)) as group (group.key)}
                {#if group.values.length}
                  <button
                    type="button"
                    class="ml-chip"
                    data-author-group={group.key}
                    aria-pressed={group.values.every((value) => selection.author.includes(value))}
                    onclick={() => toggleAll('author', [...group.values])}>{t(group.key)}</button
                  >
                {/if}
              {/each}
            </div>
          {/if}
          <div class="ml-popover-chips">
            {#each facetValues(facet) as { value, count: n } (value)}
              <button
                type="button"
                class="ml-chip"
                aria-pressed={selection[facet].includes(value)}
                onclick={() => toggle(facet, value)}
                >{valueLabel(facet, value)} <span class="ml-n">{number.format(n)}</span></button
              >
            {/each}
          </div>
          <div class="ml-popover-actions">
            <button
              type="button"
              class="ml-text-button"
              onclick={() => {
                openFacet = null
                dialog?.querySelector<HTMLElement>(`[data-facet-button="${facet}"]`)?.focus()
              }}>{t('done')}</button
            >
          </div>
        </div>
      {/if}
    </div>
  {/each}
  <span class="ml-divider" aria-hidden="true"></span>
  {#each TEMPO_BANDS as value (value)}
    <button
      type="button"
      class="ml-chip"
      aria-pressed={selection.tempo.includes(value)}
      onclick={() => toggle('tempo', value)}>{t(`tempo_${value}`)}</button
    >
  {/each}
  <span class="ml-divider" aria-hidden="true"></span>
  {#each LENGTH_BANDS as value (value)}
    <button
      type="button"
      class="ml-chip"
      aria-pressed={selection.length.includes(value)}
      onclick={() => toggle('length', value)}>{t(`length_${value}`)}</button
    >
  {/each}
  <span class="ml-divider" aria-hidden="true"></span>
  <button
    type="button"
    class="ml-chip"
    aria-pressed={selection.loop.includes('loop')}
    onclick={() => toggle('loop', 'loop')}>{t('loopsOnly')}</button
  >
</div>

{#if filtered}
  <div class="ml-chosen">
    {#each LISTED as facet (facet)}
      {#each selection[facet] as value (value)}
        <button
          type="button"
          class="ml-chip ml-chosen-chip"
          aria-label={t('removeFilter', { name: valueLabel(facet, value) })}
          onclick={() => toggle(facet, value)}
          >{valueLabel(facet, value)}<svg viewBox="0 0 16 16" aria-hidden="true"
            ><path d="m5 5 6 6M11 5l-6 6" stroke="currentColor" stroke-width="1.5" /></svg
          ></button
        >
      {/each}
    {/each}
    <button type="button" class="ml-text-button" onclick={clearFilters}>{t('clearFilters')}</button>
  </div>
{/if}

<style>
  button,
  a {
    cursor: pointer;
    font: inherit;
    color: inherit;
  }
  a {
    text-decoration: none;
  }
  button:focus-visible,
  a:focus-visible {
    outline: 2px solid var(--kind-music-accent);
    outline-offset: 1px;
  }
  .ml-filters,
  .ml-chosen {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 10px 20px 0;
  }
  .ml-divider {
    width: 1px;
    height: 20px;
    margin: 0 4px;
    background: var(--border);
  }
  .ml-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 30px;
    padding: 4px 10px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
    color: var(--text-secondary);
    white-space: nowrap;
  }
  .ml-chip:hover {
    background: var(--hover);
    color: var(--text);
  }
  .ml-chip[aria-pressed='true'],
  .ml-chip[aria-current='page'],
  .ml-chosen-chip {
    border-color: var(--kind-music-accent);
    background: var(--kind-music-accent);
    color: var(--kind-music-on-accent);
  }
  /* only the facet chips have counts; a sort link (aria-current) has none */
  .ml-chip[aria-pressed='true'] .ml-n {
    color: inherit;
  }
  .ml-chip[aria-pressed='true'] .ml-badge {
    background: var(--kind-music-on-accent);
    color: var(--kind-music-accent);
  }
  /* above the dialog's 16px for every svg (same specificity, later in one stylesheet before the split) */
  :global(.music-library) .ml-chosen-chip svg {
    width: 12px;
    height: 12px;
  }
  .ml-badge {
    min-width: 18px;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--kind-music-accent);
    color: var(--kind-music-on-accent);
    font-size: 11px;
    text-align: center;
  }
  .ml-caret {
    width: 12px;
    height: 12px;
  }
  .ml-n {
    color: var(--text-tertiary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .ml-facet {
    position: relative;
  }
  .ml-popover {
    position: absolute;
    top: calc(100% + 6px);
    inset-inline-start: 0;
    z-index: 5;
    width: min(420px, calc(100vw - 48px));
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .ml-popover-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    max-height: 280px;
    overflow-y: auto;
  }
  .ml-author-groups {
    margin-bottom: 10px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border);
  }
  .ml-popover-actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 10px;
  }
  .ml-text-button {
    padding: 6px 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--kind-music-accent);
    font-weight: 600;
  }
  .ml-text-button:hover {
    background: var(--hover);
  }
  @media (max-width: 720px) {
    .ml-filters,
    .ml-chosen {
      padding: 8px 16px 0;
      flex-wrap: nowrap;
      overflow-x: auto;
    }
    .ml-facet {
      position: static;
    }
    .ml-popover {
      position: fixed;
      top: auto;
      bottom: 0;
      inset-inline: 0;
      width: auto;
      border-radius: 14px 14px 0 0;
    }
  }
</style>
