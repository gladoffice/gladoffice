<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. Svelte port of the shared Word-style palette (@gladoffice/ui color-picker.tsx),
     moved from the Sheets chrome (@gladoffice/ui/svelte/ColorPicker.svelte); labels and
     palette come in as props. -->
<!-- Automatic/None, theme colours with their tint and shade grid, standard colours
     and a "More Colors…" native picker. The caller owns open state and anchoring. -->
<script lang="ts">
  import {
    STANDARD_COLORS,
    THEME_COLORS,
    THEME_COLOR_SHADES,
    type ColorSwatch,
  } from '../color-palette'

  let {
    value,
    className = '',
    auto,
    themeColors,
    standardColors,
    moreColors,
    themeSwatches = THEME_COLORS,
    themeShades = THEME_COLOR_SHADES,
    standardSwatches = STANDARD_COLORS,
    onPick,
    onMoreInput,
  }: {
    /** #RRGGBB in any case; null = automatic / none */
    value: string | null
    className?: string
    /** label of the full-width top entry; omitted hides it */
    auto?: string | undefined
    /** section title and grid name of the theme colours */
    themeColors: string
    /** section title and grid name of the standard colours */
    standardColors: string
    /** label of the native-picker row; omitted hides it */
    moreColors?: string | undefined
    /** top row (hex without #); defaults to the Office theme */
    themeSwatches?: readonly ColorSwatch[] | undefined
    /** tint and shade rows, one column per theme colour */
    themeShades?: readonly (readonly string[])[] | undefined
    /** bottom row; defaults to Word's standard colours */
    standardSwatches?: readonly ColorSwatch[] | undefined
    /** a swatch emits "#RRGGBB" (upper case); the automatic entry emits null */
    onPick: (hex: string | null) => void
    /** live input from the native picker (it stays open, so the panel must too) */
    onMoreInput?: (hex: string) => void
  } = $props()

  interface Cell {
    hex: string
    title: string
  }
  const normalize = (hex: string): string => `#${hex.replace(/^#/, '').toUpperCase()}`
  const current = $derived(value ? normalize(value) : null)
  const rows: Cell[][] = $derived([
    themeSwatches.map((swatch) => ({ hex: swatch.hex, title: swatch.name })),
    ...themeShades.map((shades) => shades.map((hex) => ({ hex, title: `#${hex}` }))),
    standardSwatches.map((swatch) => ({ hex: swatch.hex, title: swatch.name })),
  ])
  let root: HTMLDivElement | undefined = $state()
  let focusPos: string | null = $state(null)
  // One tab stop: the selected swatch, else the first; arrows rove from there.
  const selectedPos = $derived.by(() => {
    for (const [r, row] of rows.entries())
      for (const [c, cell] of row.entries()) if (current === `#${cell.hex}`) return `${r}-${c}`
    return '0-0'
  })
  const activePos = $derived(focusPos ?? selectedPos)

  function move(event: KeyboardEvent, r: number, c: number): void {
    const len = (i: number): number => rows[i]?.length ?? 0
    let nr = r
    let nc = c
    switch (event.key) {
      case 'ArrowRight':
        nc += 1
        if (nc >= len(r)) {
          nr = (r + 1) % rows.length
          nc = 0
        }
        break
      case 'ArrowLeft':
        nc -= 1
        if (nc < 0) {
          nr = (r + rows.length - 1) % rows.length
          nc = len(nr) - 1
        }
        break
      case 'ArrowDown':
        nr = (r + 1) % rows.length
        break
      case 'ArrowUp':
        nr = (r + rows.length - 1) % rows.length
        break
      case 'Home':
        nc = 0
        break
      case 'End':
        nc = len(r) - 1
        break
      default:
        return
    }
    event.preventDefault()
    nc = Math.min(nc, len(nr) - 1)
    focusPos = `${nr}-${nc}`
    root?.querySelector<HTMLElement>(`[data-pos="${focusPos}"]`)?.focus()
  }
</script>

{#snippet gridRow(r: number)}
  <div role="row" class="gcp-row">
    {#each rows[r] ?? [] as cell, c (`${r}-${c}`)}
      {@const pos = `${r}-${c}`}
      {@const selected = current === `#${cell.hex}`}
      <button
        type="button"
        role="gridcell"
        data-pos={pos}
        tabindex={pos === activePos ? 0 : -1}
        aria-selected={selected}
        aria-label={cell.title}
        class="gcp-swatch"
        class:selected
        title={cell.title}
        style:background="#{cell.hex}"
        onmousedown={(event) => event.preventDefault()}
        onfocus={() => (focusPos = pos)}
        onkeydown={(event) => move(event, r, c)}
        onclick={() => onPick(`#${cell.hex}`)}
      ></button>
    {/each}
  </div>
{/snippet}

<div bind:this={root} class="gcp-palette {className}">
  {#if auto}
    <button
      type="button"
      class="gcp-auto"
      class:selected={!current}
      aria-pressed={!current}
      onmousedown={(event) => event.preventDefault()}
      onclick={() => onPick(null)}>{auto}</button
    >
  {/if}
  <div class="gcp-section-title">{themeColors}</div>
  <div class="gcp-theme-base" role="grid" aria-label={themeColors}>{@render gridRow(0)}</div>
  <div class="gcp-theme-shades" role="grid" aria-label={themeColors}>
    {#each themeShades as _shades, r (r)}{@render gridRow(r + 1)}{/each}
  </div>
  <div class="gcp-section-title">{standardColors}</div>
  <div class="gcp-standard-row" role="grid" aria-label={standardColors}>
    {@render gridRow(themeShades.length + 1)}
  </div>
  {#if moreColors}
    <label class="gcp-more">
      <span class="gcp-more-icon">
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.2"
          aria-hidden="true"
        >
          <path
            d="M8 12.98a4.98 4.98 0 1 1 4.98-4.98c0 2.44-1.74 2.49-2.74 2.49-.8 0-1.25.5-1.25 1.25 0 .7-.45 1.25-1 1.25Z"
          />
          <circle cx="8.83" cy="4.93" r="0.71" fill="currentColor" stroke="none" />
          <circle cx="11.07" cy="6.71" r="0.71" fill="currentColor" stroke="none" />
          <circle cx="6.09" cy="5.51" r="0.71" fill="currentColor" stroke="none" />
          <circle cx="4.93" cy="8.25" r="0.71" fill="currentColor" stroke="none" />
        </svg>
      </span>
      {moreColors}
      <input
        type="color"
        value={(current ?? '#4472C4').toLowerCase()}
        oninput={(event) => onMoreInput?.(event.currentTarget.value)}
        onchange={(event) => {
          if (!onMoreInput) onPick(normalize(event.currentTarget.value))
        }}
      />
    </label>
  {/if}
</div>
