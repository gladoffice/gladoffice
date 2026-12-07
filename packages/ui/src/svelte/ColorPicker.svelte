<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. The suite's one Word-style palette (a Svelte port of the former React color-picker.tsx),
     moved from the Sheets chrome (@gladoffice/ui/svelte/ColorPicker.svelte); labels and
     palette come in as props. -->
<!-- Automatic/None, theme colours with their tint and shade grid, standard colours
     and "More Colors…", which opens the suite's colour square and hex field in the panel
     (no native picker: WebKitGTK opens a separate GTK dialog for one). The caller owns open
     state and anchoring. -->
<script lang="ts">
  import { format } from '@gladoffice/i18n'
  import { formatColor, parseColor, type Rgba } from '../color'
  import {
    STANDARD_COLORS,
    THEME_COLORS,
    THEME_COLOR_SHADES,
    normalizeSwatchHex,
    swatchGridMove,
    type ColorSwatch,
  } from '../color-palette'
  import { colorPickerLabels } from '../strings-color-picker'
  import HexField from './HexField.svelte'
  import HsvPicker from './HsvPicker.svelte'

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

  let more = $state(false)
  const labels = $derived(more ? colorPickerLabels() : null)
  function moreInput(rgba: Rgba | null): void {
    if (!rgba) return
    const hex = formatColor({ ...rgba, a: 1 })
    if (onMoreInput) onMoreInput(hex)
    else onPick(normalizeSwatchHex(hex))
  }

  interface Cell {
    hex: string
    title: string
  }
  const current = $derived(value ? normalizeSwatchHex(value) : null)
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
    const next = swatchGridMove(
      event.key,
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
    {#if labels}
      <div class="gcp-custom">
        <HsvPicker
          color={current ?? '#4472C4'}
          height={150}
          labels={{
            area: labels.color,
            areaText: (s, v) => format(labels.colorValue, { s, v }),
            hue: labels.hue,
          }}
          onChange={moreInput}
        />
        <HexField
          class="gcp-hex"
          color={current ?? '#4472C4'}
          label={labels.hex}
          onChange={(hex) => moreInput(parseColor(hex))}
        />
      </div>
    {/if}
    <button
      type="button"
      class="gcp-more"
      aria-expanded={more}
      onmousedown={(event) => event.preventDefault()}
      onclick={() => (more = !more)}
    >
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
    </button>
  {/if}
</div>
