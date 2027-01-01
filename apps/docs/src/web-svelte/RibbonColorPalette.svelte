<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { isRtlLang, type Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import {
    STANDARD_COLORS,
    swatchGridMove,
    THEME_COLORS,
    THEME_COLOR_SHADES,
  } from '@gladoffice/ui/color-palette'
  import { isComposing } from '@gladoffice/ui/composing'
  import type MoreColorsRow from '@gladoffice/ui/svelte/MoreColors.svelte'
  import { COLOR_NAME_KEYS, type RibbonColorPaletteProps } from '../renderer/ribbon-color-model'
  let {
    current,
    noneLabel,
    onPick,
    canEdit = true,
    lang,
  }: RibbonColorPaletteProps & { lang: Lang } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  // the More Colors row loads on the first open of a palette, not with the ribbon
  let MoreColors: typeof MoreColorsRow | null = $state.raw(null)
  $effect(() => {
    void import('@gladoffice/ui/svelte/MoreColors.svelte').then(
      (module) => (MoreColors = module.default),
    )
  })
  const rows = $derived([
    THEME_COLORS.map((color) => ({ hex: color.hex, label: t(COLOR_NAME_KEYS[color.hex]) })),
    ...THEME_COLOR_SHADES.map((row, r) =>
      row.map((hex, c) => ({ hex, label: t('ribbonThemeColorShadeTip', { r: r + 1, c: c + 1 }) })),
    ),
    STANDARD_COLORS.map((color) => ({ hex: color.hex, label: t(COLOR_NAME_KEYS[color.hex]) })),
  ])
  const selected = $derived(current?.replace(/^#/, '').toUpperCase() ?? null)
  const selectedPos = $derived.by(() => {
    for (const [r, row] of rows.entries())
      for (const [c, cell] of row.entries()) if (cell.hex === selected) return `${r}-${c}`
    return '0-0'
  })
  let focusPos = $state<string | null>(null)
  let root: HTMLDivElement
  function pick(hex: string | null) {
    if (canEdit) onPick(hex)
  }
  function move(event: KeyboardEvent, r: number, c: number) {
    if (isComposing(event)) return
    const lengths = rows.map((row) => row.length)
    const next = swatchGridMove(event.key, r, c, lengths, isRtlLang(lang))
    if (!next) return
    event.preventDefault()
    event.stopPropagation()
    focusPos = `${next[0]}-${next[1]}`
    root.querySelector<HTMLElement>(`[data-pos="${focusPos}"]`)?.focus()
  }
</script>

{#snippet gridRow(r: number)}
  <div role="row" class="gcp-row">
    {#each rows[r] as cell, c (`${r}-${c}`)}
      {@const pos = `${r}-${c}`}
      <button
        type="button"
        role="gridcell"
        data-pos={pos}
        disabled={!canEdit}
        tabindex={pos === (focusPos ?? selectedPos) ? 0 : -1}
        aria-selected={selected === cell.hex}
        aria-label={cell.label}
        title={cell.label}
        class={`gcp-swatch${selected === cell.hex ? ' selected' : ''}`}
        style:background={`#${cell.hex}`}
        onmousedown={(event) => event.preventDefault()}
        onfocus={() => {
          focusPos = pos
        }}
        onkeydown={(event) => move(event, r, c)}
        onclick={() => pick(cell.hex)}
      ></button>
    {/each}
  </div>
{/snippet}
<!-- a ribbon panel itself, so the ribbon layout places it under its trigger -->
<div bind:this={root} data-rb-panel="" class="gcp-palette docs-color-pop">
  <button
    aria-pressed={!selected}
    type="button"
    disabled={!canEdit}
    class={`gcp-auto${!selected ? ' selected' : ''}`}
    onmousedown={(event) => event.preventDefault()}
    onclick={() => pick(null)}>{noneLabel}</button
  >
  <div class="gcp-section-title">{t('ribbonThemeColorsSection')}</div>
  <div class="gcp-theme-base" role="grid" aria-label={t('ribbonThemeColorsSection')}>
    {@render gridRow(0)}
  </div>
  <div class="gcp-theme-shades" role="grid" aria-label={t('ribbonThemeColorsSection')}>
    {#each THEME_COLOR_SHADES as _, r}{@render gridRow(r + 1)}{/each}
  </div>
  <div class="gcp-section-title">{t('ribbonStandardColors')}</div>
  <div class="gcp-standard-row" role="grid" aria-label={t('ribbonStandardColors')}>
    {@render gridRow(rows.length - 1)}
  </div>
  {#if MoreColors}
    <MoreColors
      label={t('ribbonMoreColors')}
      color={selected ? `#${selected}` : null}
      disabled={!canEdit}
      apply={t('ribbonApply')}
      onInput={(hex) => pick(hex.slice(1).toUpperCase())}
    />
  {/if}
</div>
