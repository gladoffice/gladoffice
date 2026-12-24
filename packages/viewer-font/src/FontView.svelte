<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { tabListKeydown } from '@gladoffice/ui/tab-keys'
  import { tick } from 'svelte'
  import { groupByBlock, scriptsOf } from './blocks'
  import { text, type Key, type Strings } from './i18n'
  import type { FontInfo } from './sfnt'

  /**
   * The Font viewer's content (docs/spec/viewers.md, Font): Info, Sample and Glyphs. The
   * glyph grid draws only the rows in sight, so a CJK font of tens of thousands of
   * characters stays quick.
   */
  let {
    info,
    family,
    lang,
    strings,
  }: {
    info: FontInfo
    /** the CSS family the file is loaded under */
    family: string
    lang: Lang
    strings: Strings
  } = $props()

  const t = (key: Key, params?: Record<string, string | number>) => text(strings, lang, key, params)
  const SIZES = [12, 18, 24, 36, 48, 72, 96]
  const CELL = 48
  const OVERSCAN = 4

  let section = $state<'info' | 'sample' | 'glyphs'>('info')
  let sample = $state<string | undefined>()
  // a viewer's font never changes: the sliders start at its defaults
  // svelte-ignore state_referenced_locally
  let axisValues = $state(Object.fromEntries(info.axes.map((a) => [a.tag, a.default])))
  let status = $state('')
  let scrollTop = $state(0)
  let height = $state(0)
  let width = $state(0)

  const variation = $derived(
    info.axes.map((a) => `'${a.tag}' ${axisValues[a.tag] ?? a.default}`).join(', ') || 'normal',
  )
  const scripts = $derived(scriptsOf(info.chars).join(', '))
  const groups = $derived(groupByBlock(info.chars))
  const columns = $derived(Math.max(1, Math.floor(width / CELL)))
  /** a heading row per block, then its characters a row at a time */
  const rows = $derived.by(() => {
    const out: Array<{ heading: string } | { chars: number[] }> = []
    for (const group of groups) {
      out.push({ heading: group.block.name })
      for (let i = 0; i < group.chars.length; i += columns)
        out.push({ chars: group.chars.slice(i, i + columns) })
    }
    return out
  })
  const first = $derived(Math.max(0, Math.floor(scrollTop / CELL) - OVERSCAN))
  const last = $derived(Math.min(rows.length, Math.ceil((scrollTop + height) / CELL) + OVERSCAN))

  let grid = $state<HTMLDivElement>()
  /** the glyph the arrow keys are on: the grid's one Tab stop, else the first one drawn */
  let current = $state<number>()
  const stop = $derived.by(() => {
    const drawn = rows.slice(first, last).flatMap((row) => ('chars' in row ? row.chars : []))
    return drawn.includes(current ?? -1) ? current : drawn[0]
  })

  /** arrows, Home and End (of the row), Page Up and Down move through the glyphs */
  async function glyphKey(event: KeyboardEvent, from: number, at: number) {
    if (!grid || event.altKey || event.ctrlKey || event.metaKey) return
    const cells = (index: number) => {
      const row = rows[index]
      return row && 'chars' in row ? row.chars : undefined
    }
    const page = Math.max(1, Math.floor(height / CELL) - 1)
    const forth = getComputedStyle(grid).direction === 'rtl' ? -1 : 1
    const along = { ArrowLeft: -forth, ArrowRight: forth }[event.key]
    const down = { ArrowUp: -1, ArrowDown: 1, PageUp: -page, PageDown: page }[event.key]
    let row = from
    let column = { Home: 0, End: Infinity }[event.key] ?? at + (along ?? 0)
    if (!along && !down && column === at && !/^(Home|End)$/.test(event.key)) return
    event.preventDefault()
    const step = down ?? (column < 0 ? -1 : along && column >= cells(from)!.length ? 1 : 0)
    if (step) {
      // row 0 is a heading; every heading has glyph rows on both sides but that one
      row = Math.min(rows.length - 1, Math.max(1, from + step))
      if (!cells(row)) row = Math.max(1, row + Math.sign(step))
      if (along && row !== from) column = step < 0 ? Infinity : 0
    }
    const line = cells(row)!
    current = line[Math.min(line.length - 1, Math.max(0, column))]!
    const top = row * CELL
    if (top < grid.scrollTop) grid.scrollTop = top
    else if (top + CELL > grid.scrollTop + height) grid.scrollTop = top + CELL - height
    scrollTop = grid.scrollTop
    await tick()
    grid.querySelector<HTMLElement>('.vf-glyph[tabindex="0"]')?.focus({ preventScroll: true })
  }

  const hex = (c: number) => `U+${c.toString(16).toUpperCase().padStart(4, '0')}`

  async function copy(c: number) {
    const char = String.fromCodePoint(c)
    try {
      await navigator.clipboard.writeText(char)
      status = t('copied', { char })
    } catch {
      status = ''
    }
  }

  const facts = $derived<Array<[Key, string]>>([
    ['family', info.family],
    ['style', info.style],
    ['version', info.version],
    ['designer', info.designer],
    ['glyphCount', info.glyphCount.toLocaleString(lang)],
    ['unitsPerEm', info.unitsPerEm.toLocaleString(lang)],
    ['scripts', scripts],
  ])
  const sections = ['info', 'sample', 'glyphs'] as const
</script>

<div class="vf" style:--vf-family="'{family}', var(--font-ui)" style:--vf-variation={variation}>
  <div
    class="vf-tabs"
    role="tablist"
    tabindex="-1"
    aria-label={t('sections')}
    onkeydown={(event) =>
      tabListKeydown(
        event,
        [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')],
        getComputedStyle(event.currentTarget).direction === 'rtl',
      )}
  >
    {#each sections as id (id)}
      <button
        type="button"
        role="tab"
        aria-selected={section === id}
        tabindex={section === id ? 0 : -1}
        onclick={() => (section = id)}>{t(id)}</button
      >
    {/each}
  </div>

  {#if section === 'info'}
    <!-- no control inside: the panel takes the focus, so the keys scroll it (WCAG 2.1.1) -->
    <div class="vf-panel vf-scroll" role="tabpanel" tabindex="0" aria-label={t('info')}>
      <dl class="vf-facts">
        {#each facts as [key, value] (key)}
          <dt>{t(key)}</dt>
          <dd>{value || '—'}</dd>
        {/each}
        {#if info.axes.length}
          <dt>{t('axes')}</dt>
          <dd>
            {#each info.axes as axis (axis.tag)}
              <div>{axis.name} ({axis.tag}): {axis.min} – {axis.max}, {axis.default}</div>
            {/each}
          </dd>
        {/if}
        <dt>{t('license')}</dt>
        <dd class="vf-license">{info.license || '—'}</dd>
      </dl>
    </div>
  {:else if section === 'sample'}
    <div class="vf-panel vf-scroll" role="tabpanel">
      <div class="vf-controls">
        <input
          class="vf-text"
          type="text"
          aria-label={t('sampleText')}
          value={sample ?? t('sampleDefault')}
          oninput={(event) => (sample = event.currentTarget.value)}
        />
        {#each info.axes as axis (axis.tag)}
          <label class="vf-axis">
            <span>{axis.name}</span>
            <input
              type="range"
              min={axis.min}
              max={axis.max}
              step={axis.max - axis.min > 10 ? 1 : 0.01}
              bind:value={axisValues[axis.tag]}
            />
            <output>{axisValues[axis.tag]}</output>
          </label>
        {/each}
      </div>
      {#each SIZES as size (size)}
        <div class="vf-sample-row">
          <span class="vf-size">{size}px</span>
          <p class="vf-font vf-sample" style:font-size="{size}px">{sample ?? t('sampleDefault')}</p>
        </div>
      {/each}
    </div>
  {:else}
    <div
      class="vf-panel vf-grid"
      role="tabpanel"
      bind:this={grid}
      bind:clientHeight={height}
      bind:clientWidth={width}
      onscroll={(event) => (scrollTop = event.currentTarget.scrollTop)}
    >
      {#if info.chars.length === 0}
        <p class="vf-empty">{t('noGlyphs')}</p>
      {/if}
      <div class="vf-rows" style:height="{rows.length * CELL}px">
        {#each rows.slice(first, last) as row, i (first + i)}
          <div class="vf-row" style:top="{(first + i) * CELL}px">
            {#if 'heading' in row}
              <h3 class="vf-block">{row.heading}</h3>
            {:else}
              {#each row.chars as c, column (c)}
                <button
                  type="button"
                  class="vf-glyph vf-font"
                  title={hex(c)}
                  aria-label={hex(c)}
                  tabindex={c === stop ? 0 : -1}
                  onkeydown={(event) => glyphKey(event, first + i, column)}
                  onfocus={() => (current = c)}
                  onclick={() => copy(c)}>{String.fromCodePoint(c)}</button
                >
              {/each}
            {/if}
          </div>
        {/each}
      </div>
    </div>
  {/if}
  <p class="vf-status" role="status">{status}</p>
</div>

<style>
  .vf {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    font: var(--text-md) / 1.4 var(--font-ui);
    color: var(--text);
    background: var(--surface);
  }
  .vf-tabs {
    display: flex;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-4) 0;
    border-bottom: 1px solid var(--border);
  }
  .vf-tabs button {
    padding: var(--space-2) var(--space-4);
    border: 0;
    border-bottom: 2px solid transparent;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    cursor: pointer;
  }
  .vf-tabs button:hover {
    color: var(--text);
  }
  .vf-tabs button[aria-selected='true'] {
    border-bottom-color: var(--accent);
    color: var(--text);
  }
  .vf-panel {
    flex: 1;
    min-height: 0;
  }
  .vf-scroll {
    overflow: auto;
    padding: var(--space-5) var(--space-4);
  }
  .vf-facts {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: var(--space-2) var(--space-5);
    margin: 0;
    max-width: 960px;
  }
  .vf-facts dt {
    color: var(--text-secondary);
  }
  .vf-facts dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .vf-license {
    white-space: pre-wrap;
  }
  .vf-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-5);
    margin-bottom: var(--space-5);
  }
  .vf-text {
    flex: 1 1 280px;
    min-width: 0;
    height: var(--control-height);
    padding: 0 var(--space-3);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
  }
  .vf-axis {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .vf-axis input {
    cursor: pointer;
  }
  .vf-axis output {
    min-width: 3em;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
  }
  .vf-font {
    font-family: var(--vf-family);
    font-variation-settings: var(--vf-variation);
  }
  .vf-sample-row {
    display: flex;
    align-items: baseline;
    gap: var(--space-4);
    border-top: 1px solid var(--border-subtle);
  }
  .vf-size {
    flex: none;
    width: 3.5em;
    color: var(--text-tertiary);
    font-size: var(--text-sm);
  }
  .vf-scroll:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .vf-sample {
    margin: var(--space-2) 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: 1.3;
  }
  .vf-grid {
    position: relative;
    overflow: auto;
    margin: 0 var(--space-4);
  }
  .vf-rows {
    position: relative;
  }
  .vf-row {
    position: absolute;
    inset-inline: 0;
    display: flex;
    height: 48px;
  }
  .vf-block {
    align-self: end;
    margin: 0 0 var(--space-2);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .vf-glyph {
    flex: none;
    width: 48px;
    height: 48px;
    padding: 0;
    border: 1px solid var(--border-subtle);
    margin: 0 -1px -1px 0;
    background: var(--surface);
    color: var(--text);
    font-size: 24px;
    line-height: 1;
    cursor: pointer;
  }
  .vf-glyph:hover {
    background: var(--hover);
  }
  .vf-empty {
    color: var(--text-secondary);
    text-align: center;
  }
  .vf-status {
    min-height: 1.4em;
    margin: 0;
    padding: var(--space-1) var(--space-4);
    border-top: 1px solid var(--border);
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
</style>
