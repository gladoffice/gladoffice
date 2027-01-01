<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The shared font picker (docs/spec/fonts.md, Two groups), from the artboard's former
     FontList (from the design editor, Apache-2.0, same author as GladOffice). A search box over one virtualized
     listbox: "On this device", "GladOffice fonts" (first the Office families drawn with
     metric-compatible faces, each noting its face), then the document's other fonts. The search
     box keeps focus; ArrowUp and ArrowDown move through the options, Enter picks one.
     A host with its own combobox (Docs' ribbon font box) hides the search box, passes
     the search text and the highlighted family, and steps through the fonts with
     `step`. Styled with the @gladoffice/ui tokens, which the host page loads. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { format, type Lang, type Params } from '@gladoffice/i18n'
  import { isComposing } from '@gladoffice/ui/composing'
  import { fontFamiliesFor } from '@gladoffice/ui/font-list'
  import { isSymbolFontFamily } from '@gladoffice/ui/symbol-fonts'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'
  import {
    FEATURED_FONTS,
    FONT_CATEGORIES,
    SCRIPT_FILTERS,
    fontInfo,
    fontRankReady,
    isCjkScript,
    loadFontRank,
    searchFonts,
    supportsCjk,
    type FontInfo,
  } from './catalog'
  import { CJK_STYLE_LABELS, type CjkStyle } from './cjkStyles'
  import {
    cachedDeviceFamilies,
    canListAllDeviceFonts,
    loadDeviceFamilies,
    probeDeviceFonts,
  } from './device'
  import { ensureFont, ensurePreviewFont, previewable } from './loader'
  import { GROUP_LABELS, pickerRows, type PickerRow } from './picker'

  let {
    value,
    onPick,
    t = format,
    lang = 'en',
    documentFamilies = [],
    filters = false,
    height = 332,
    searchBox = true,
    query = $bindable(''),
    activeFamily,
    loads = () => true,
  }: {
    /** the current family */
    value: string
    onPick: (family: string) => void
    /** translates the picker's English strings (FONT_PICKER_STRINGS) */
    t?: (source: string, params?: Params) => string
    /** the UI language: orders the probed device families */
    lang?: Lang
    /** the families the open document names: those in neither group are listed apart */
    documentFamilies?: readonly string[]
    /** Design's category, script and CJK-style filters over the GladOffice fonts */
    filters?: boolean
    /** the list's height in px */
    height?: number
    /** false: the host's own combobox drives the list (no search box, focus stays with the host) */
    searchBox?: boolean
    /** the search text */
    query?: string
    /** set by a host without the search box: the highlighted family */
    activeFamily?: string | null
    /**
     * Asked before the picker loads a GladOffice family (to preview or pick it); false
     * leaves it unloaded and its row in the UI font. Docs keeps its calibrated families.
     */
    loads?: (family: string) => boolean
  } = $props()

  const ROW_HEIGHT = 34
  const propsId = $props.id()
  const uid = `font-picker-${propsId}`

  let category = $state('all')
  let script = $state('all')
  let cjkStyle = $state<CjkStyle | 'all'>('all')
  let scrollTop = $state(0)
  let active = $state(-1)
  let list = $state<HTMLElement>()
  let probed = $state.raw<readonly string[]>([])
  let listed = $state.raw<readonly string[]>(cachedDeviceFamilies())
  const canListAll = canListAllDeviceFonts()

  const cjkMode = $derived(isCjkScript(script))
  const filtering = $derived(category !== 'all' || script !== 'all')
  const docFamilies = $derived([...documentFamilies, value])

  // the device families found without a prompt: the common ones and the document's own
  $effect(() => {
    const candidates = [...new Set([...fontFamiliesFor(lang), ...docFamilies])]
    let live = true
    void probeDeviceFonts(candidates).then((found) => {
      if (live) probed = found
    })
    return () => {
      live = false
    }
  })

  // the names-first order's code loads with the first search, not with the first open
  // (catalog.ts, loadFontRank); until it is in, or when its load fails, popularity alone
  let ranked = $state(fontRankReady())
  $effect(() => {
    if (!query.trim() || ranked) return
    let live = true
    void loadFontRank().then((ok) => {
      if (live && ok) ranked = true
    })
    return () => {
      live = false
    }
  })

  const gladoffice = $derived.by(() => {
    const results = searchFonts(query, cjkMode ? 'all' : category, {
      limit: 2000,
      script: script === 'all' ? undefined : script,
      cjkStyle: cjkMode && cjkStyle !== 'all' ? cjkStyle : undefined,
      lang,
      namesFirst: ranked,
    })
    if (query.trim() || filtering) return results
    // no filter: a curated set first, then everything by popularity
    const featured = FEATURED_FONTS.map((f) => fontInfo(f)).filter((f): f is FontInfo => !!f)
    const first = new Set(featured.map((f) => f.f))
    return [...featured, ...results.filter((f) => !first.has(f.f))]
  })

  const rows = $derived(
    pickerRows({
      query,
      probed,
      listed,
      canListAll,
      gladoffice: gladoffice.map((f) => f.f),
      filtering,
      documentFamilies: docFamilies,
    }),
  )
  const fontCount = $derived(rows.filter((r) => r.kind === 'font').length)
  const selectable = (row: PickerRow | undefined) => !!row && row.kind !== 'group'
  const indexOf = (family: string | null | undefined) =>
    family
      ? rows.findIndex((r) => r.kind === 'font' && r.family.toLowerCase() === family.toLowerCase())
      : -1
  /** the highlighted row: the picker's own, or the host's family */
  const current = $derived(activeFamily === undefined ? active : indexOf(activeFamily))

  const start = $derived(Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 4))
  const visible = $derived(
    rows
      .slice(start, Math.min(rows.length, start + Math.ceil(height / ROW_HEIGHT) + 8))
      .map((row, i) => ({ row, index: start + i })),
  )

  // the GladOffice rows on screen preview their faces once scrolling rests, not every row
  // passed on the way (each is a download and a stylesheet change)
  $effect(() => {
    const families = visible.flatMap(({ row }) =>
      row.kind === 'font' && row.group === 'gladoffice' && previewable(row.family)
        ? [row.family]
        : [],
    )
    const timer = setTimeout(
      () => families.filter((family) => loads(family)).forEach(ensurePreviewFont),
      150,
    )
    return () => clearTimeout(timer)
  })

  /** filters and searches start the list over from the top */
  const restart = (apply: () => void) => {
    apply()
    scrollTop = 0
    active = -1
    if (list) list.scrollTop = 0
  }

  // a host's search text starts the list over too
  $effect(() => {
    if (searchBox) return
    void query
    untrack(() => restart(() => {}))
  })

  /** Scroll the row at `index` into the list's view. */
  function reveal(index: number): void {
    const top = index * ROW_HEIGHT
    if (top < scrollTop) scrollTop = top
    else if (top + ROW_HEIGHT > scrollTop + height) scrollTop = top + ROW_HEIGHT - height
    if (list) list.scrollTop = scrollTop
  }

  // the host's highlighted family stays in view
  $effect(() => {
    const index = current
    if (activeFamily !== undefined && index >= 0) untrack(() => reveal(index))
  })

  /**
   * For a host without the search box: the font after (1) or before (-1) `from`, or
   * the first font when `from` is not listed; null past either end.
   */
  export function step(from: string | null | undefined, by: 1 | -1): string | null {
    const start = indexOf(from)
    let next = start
    const direction = start < 0 ? 1 : by
    do next += direction
    while (next >= 0 && next < rows.length && rows[next]?.kind !== 'font')
    const row = rows[next]
    return row?.kind === 'font' ? row.family : null
  }

  function listAll(): void {
    // called within the click or key press: the browser may show its permission prompt
    void loadDeviceFamilies().then((families) => (listed = families))
  }

  function choose(row: PickerRow): void {
    if (row.kind === 'list-all') listAll()
    else if (row.kind === 'font') {
      if (row.group === 'gladoffice' && !row.face && loads(row.family)) void ensureFont(row.family)
      onPick(row.family)
    }
  }

  function move(step: 1 | -1): void {
    let next = active
    do next += step
    while (next >= 0 && next < rows.length && !selectable(rows[next]))
    if (next < 0 || next >= rows.length) return
    active = next
    reveal(next)
  }

  function keydown(event: KeyboardEvent): void {
    if (isComposing(event)) return
    const row = rows[active]
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      move(event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter' && row && selectable(row)) {
      event.preventDefault()
      choose(row)
    }
  }

  /** Short per-script sample beside a CJK family's name (its Latin name shows no CJK). */
  function cjkSample(family: string): string | undefined {
    const info = fontInfo(family)
    if (!info || !supportsCjk(info)) return undefined
    if (info.s.some((s) => s.includes('chinese'))) return '永字八法'
    if (info.s.includes('japanese')) return '永字体験'
    if (info.s.includes('korean')) return '한글'
    return undefined
  }

  /**
   * The face a row previews: its own, except GladOffice families shipped whole, symbol fonts
   * (their names would draw as pictures) and unavailable names. An Office family drawn with
   * a metric-compatible face previews its Office name: the face where the editor declared
   * it, the UI font otherwise (the picker never downloads it).
   */
  function preview(row: PickerRow & { kind: 'font' }): string | undefined {
    if (row.group === 'device' || row.face)
      return isSymbolFontFamily(row.family)
        ? undefined
        : `${JSON.stringify(row.family)}, var(--font-ui)`
    if (row.group === 'gladoffice' && previewable(row.family) && loads(row.family))
      return `${JSON.stringify(row.family)}, var(--font-ui)`
    return undefined
  }

  const optionId = (index: number) => `${uid}-${index}`
</script>

<div class="font-picker">
  <div class="head" class:bare={!searchBox && !filters}>
    {#if searchBox}<div class="search">
        <svg viewBox="0 0 24 24" aria-hidden="true"
          ><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg
        >
        <input
          {@attach (node) => node.focus()}
          value={query}
          oninput={(e) => {
            const next = e.currentTarget.value
            restart(() => (query = next))
          }}
          onkeydown={keydown}
          role="combobox"
          aria-expanded="true"
          aria-controls="{uid}-list"
          aria-activedescendant={current >= 0 ? optionId(current) : undefined}
          aria-autocomplete="list"
          aria-label={t('Font family')}
          placeholder={t('Search {count} fonts…', { count: fontCount.toLocaleString(lang) })}
        />
      </div>{/if}
    {#if filters}
      <div class="chips">
        {#if cjkMode}
          <button
            type="button"
            class:on={cjkStyle === 'all'}
            aria-pressed={cjkStyle === 'all'}
            onclick={() => restart(() => (cjkStyle = 'all'))}>{t('All')}</button
          >
          {#each Object.keys(CJK_STYLE_LABELS) as CjkStyle[] as s (s)}
            <button
              type="button"
              class:on={cjkStyle === s}
              aria-pressed={cjkStyle === s}
              onclick={() => restart(() => (cjkStyle = s))}>{t(CJK_STYLE_LABELS[s])}</button
            >
          {/each}
        {:else}
          {#each FONT_CATEGORIES as c (c.id)}
            <button
              type="button"
              class:on={category === c.id}
              aria-pressed={category === c.id}
              onclick={() => restart(() => (category = c.id))}>{t(c.label)}</button
            >
          {/each}
        {/if}
      </div>
      <!-- the shared Select, drawn at once and loaded while idle: Design's text toolbar holds
           this picker at its opening (docs/spec/shell.md, Selects are our own) -->
      <LazySelect
        class="script-filter"
        value={script}
        options={SCRIPT_FILTERS.map((s) => ({ value: s.id as string, label: t(s.label) }))}
        onchange={(e) => {
          const next = e.currentTarget.value
          restart(() => {
            script = next
            if (!isCjkScript(next)) cjkStyle = 'all'
          })
        }}
        aria-label={t('Filter by script')}
      />
    {/if}
  </div>

  <div
    bind:this={list}
    class="scroll"
    style:height="{height}px"
    onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}
  >
    <div
      id="{uid}-list"
      role="listbox"
      aria-label={t('Font family')}
      class="rows"
      style:height="{rows.length * ROW_HEIGHT}px"
    >
      {#each visible as { row, index } (index)}
        {#if row.kind === 'group'}
          <div
            class="group"
            data-font-group={row.group}
            aria-hidden="true"
            style:top="{index * ROW_HEIGHT}px"
          >
            {t(GROUP_LABELS[row.group])}
          </div>
        {:else if row.kind === 'list-all'}
          <div
            id={optionId(index)}
            role="option"
            tabindex="-1"
            aria-selected="false"
            class="row action"
            class:active={index === current}
            data-font-list-all
            style:top="{index * ROW_HEIGHT}px"
            onclick={() => choose(row)}
            onkeydown={keydown}
          >
            {t('Show all fonts on this device')}
          </div>
        {:else}
          {@const sample = row.group === 'gladoffice' ? cjkSample(row.family) : undefined}
          {@const face = preview(row)}
          <div
            id={optionId(index)}
            role="option"
            tabindex="-1"
            aria-selected={row.family === value}
            title={row.group === 'document' ? t('Not available on this device') : undefined}
            class="row"
            class:active={index === current}
            class:unavailable={row.group === 'document'}
            data-font-family={row.family}
            data-group={row.group}
            data-face={row.face}
            style:top="{index * ROW_HEIGHT}px"
            onclick={() => choose(row)}
            onkeydown={keydown}
          >
            <span class="label">
              <span class="name" style:font-family={face}>{row.family}</span>
              {#if row.face}<span class="face">{row.face}</span>{/if}
            </span>
            <span class="end">
              {#if sample}<span class="sample" style:font-family={face}>{sample}</span>{/if}
              {#if row.family === value}
                <svg class="check" viewBox="0 0 24 24" aria-hidden="true"
                  ><path d="M20 6 9 17l-5-5" /></svg
                >
              {/if}
            </span>
          </div>
        {/if}
      {/each}
    </div>
    {#if fontCount === 0}
      <div class="empty">{t('No fonts match')}</div>
    {/if}
  </div>
</div>

<style>
  .font-picker {
    display: flex;
    flex-direction: column;
    font-family: var(--font-ui);
    color: var(--text-primary);
  }
  .head {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 10px 10px var(--space-3);
    border-bottom: 1px solid var(--border);
  }
  .head.bare {
    display: none;
  }
  .search {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-8);
  }
  .search:focus-within {
    border-color: var(--color-border-brand);
  }
  .search svg {
    width: 13px;
    height: 13px;
    flex: none;
    fill: none;
    stroke: var(--text-tertiary);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .search input {
    width: 100%;
    padding: var(--space-2) 0;
    border: 0;
    outline: none;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: var(--text-md);
  }
  /* the box shows focus (focus-within); the field inside draws no ring of its own */
  .search input:focus-visible {
    outline: none;
  }
  .search input::placeholder {
    color: var(--text-tertiary);
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
  .chips button {
    padding: 2px var(--space-3);
    border: 0;
    border-radius: 999px;
    background: var(--bg-hover-subtle);
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: 600;
    cursor: pointer;
  }
  .chips button:hover {
    background: var(--bg-hover-strong);
  }
  .chips button.on {
    background: var(--color-btn-primary);
    color: var(--color-btn-primary-text);
  }
  /* the script filter's trigger (the shared Select): the whole width, in the secondary text */
  .head :global(.menu-select) {
    display: flex;
  }
  .head :global(.script-filter) {
    width: 100%;
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  .scroll {
    position: relative;
    overflow-y: auto;
  }
  .rows {
    position: relative;
  }
  .group,
  .row {
    position: absolute;
    left: 0;
    right: 0;
    height: 34px;
    display: flex;
    align-items: center;
    padding: 0 var(--space-4);
    box-sizing: border-box;
  }
  .group {
    align-items: flex-end;
    padding-bottom: var(--space-1);
    color: var(--text-tertiary);
    font-size: var(--text-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .row {
    justify-content: space-between;
    gap: var(--space-3);
    cursor: pointer;
  }
  .row:hover,
  .row.active {
    background: var(--bg-hover);
  }
  .row[aria-selected='true'] {
    background: var(--active-bg);
  }
  .label {
    display: flex;
    min-width: 0;
    align-items: baseline;
    gap: var(--space-2);
  }
  .face {
    flex: none;
    color: var(--text-tertiary);
    font-size: var(--text-sm);
  }
  /* the selected fill (--active-bg) leaves tertiary text under 4.5:1: full text colour */
  .row[aria-selected='true'] .face {
    color: var(--text);
  }
  .name {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: var(--text-lg);
  }
  .unavailable .name {
    color: var(--text-tertiary);
    font-style: italic;
  }
  /* a border colour is no text colour: the action row reads 4.5:1 in both themes */
  .action {
    color: var(--text-secondary);
    font-size: var(--text-md);
  }
  .end {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
  }
  .sample {
    color: var(--text-secondary);
    font-size: var(--text-md);
  }
  .check {
    width: 14px;
    height: 14px;
    fill: none;
    stroke: var(--color-border-brand);
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .empty {
    padding: var(--space-6);
    text-align: center;
    color: var(--text-tertiary);
    font-size: var(--text-md);
  }
</style>
