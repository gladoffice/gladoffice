<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. The suite's one Word-style palette (a Svelte port of the former React color-picker.tsx),
     moved from the Sheets chrome (@gladoffice/ui/svelte/ColorPicker.svelte); labels and
     palette come in as props. -->
<!-- Automatic/None, theme colours with their tint and shade grid, standard colours
     and "More Colors…", which opens the suite's colour square and hex field in the panel
     (no native picker: WebKitGTK opens a separate GTK dialog for one). The caller owns open
     state and anchoring. -->
<script lang="ts">
  import {
    STANDARD_COLORS,
    THEME_COLORS,
    THEME_COLOR_SHADES,
    normalizeSwatchHex,
    swatchGridMove,
    type ColorSwatch,
  } from '../color-palette'
  import { swatchNames } from '../strings-color-picker'
  import MoreColors from './MoreColors.svelte'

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
    /** label of the More Colors row; omitted hides it */
    moreColors?: string | undefined
    /** top row (hex without #); defaults to the Office theme */
    themeSwatches?: readonly ColorSwatch[] | undefined
    /** tint and shade rows, one column per theme colour */
    themeShades?: readonly (readonly string[])[] | undefined
    /** bottom row; defaults to Word's standard colours */
    standardSwatches?: readonly ColorSwatch[] | undefined
    /** a swatch emits "#RRGGBB" (upper case); the automatic entry emits null */
    onPick: (hex: string | null) => void
    /** live input from More Colors (#rrggbb), which keeps the panel open; without it each
     *  change is a pick */
    onMoreInput?: (hex: string) => void
  } = $props()

  interface Cell {
    hex: string
    title: string
  }
  const current = $derived(value ? normalizeSwatchHex(value) : null)
  const names = swatchNames()
  const named = ({ hex, name }: ColorSwatch): Cell => ({ hex, title: names[hex] ?? name })
  const rows: Cell[][] = $derived([
    themeSwatches.map(named),
    ...themeShades.map((shades) => shades.map((hex) => ({ hex, title: `#${hex}` }))),
    standardSwatches.map(named),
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
    // the grid is mirrored right to left, its rows' order is not
    const rtl = getComputedStyle(event.currentTarget as Element).direction === 'rtl'
    const mirrored: Record<string, string> = { ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' }
    const next = swatchGridMove(
      (rtl && mirrored[event.key]) || event.key,
      r,
      c,
      rows.map((row) => row.length),
    )
    if (!next) return
    event.preventDefault()
    focusPos = `${next[0]}-${next[1]}`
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
    <MoreColors
      label={moreColors}
      color={current}
      onInput={(hex) => (onMoreInput ? onMoreInput(hex) : onPick(normalizeSwatchHex(hex)))}
    />
  {/if}
</div>
