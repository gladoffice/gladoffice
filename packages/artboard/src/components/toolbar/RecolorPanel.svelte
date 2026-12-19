<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { Shuffle } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import {
    designPalette,
    extendedPalette,
    fixTextContrast,
    mapDocColors,
    mappingFn,
    paletteMapping,
    PRESET_PALETTES,
    isNeutral,
    replaceColorFn,
    wholePaletteMapping,
  } from '../../utils/recolor'
  import { colorKey } from '../../utils/color'
  import { ACCENT_SLOTS, mapThemeColors } from '../../utils/theme'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Segmented from '../ui/Segmented.svelte'

  // swatches stay put while open (keyed by the color they started as), so a
  // picker isn't unmounted mid-drag when its color changes
  let colors = $state.raw(designPalette(editor.doc))
  /** what each swatch's color currently is */
  let live = $state<Record<string, string>>({})
  /** whole design (backgrounds and neutrals too, text kept readable) or accents only */
  let mode = $state<'whole' | 'accents'>('whole')

  const refresh = () => {
    colors = designPalette(editor.doc)
    live = {}
  }

  const applyPalette = (palette: string[]) => {
    const colorsNow = designPalette(editor.doc)
    const map =
      mode === 'accents'
        ? paletteMapping(colorsNow, palette)
        : wholePaletteMapping(colorsNow, palette)
    if (!map.size) return
    editor.mapDocument((d) => {
      mapDocColors(d, mappingFn(map))
      // a deck's theme accents follow, so new slides and the PPTX theme match
      mapThemeColors(d, mappingFn(map), ACCENT_SLOTS)
      if (mode === 'whole') fixTextContrast(d, extendedPalette(palette))
    })
    refresh()
  }

  const shuffle = () => {
    const accents = designPalette(editor.doc).filter((c) => !isNeutral(c))
    if (accents.length < 2) return
    const map = new Map(accents.map((c, i) => [c, accents[(i + 1) % accents.length]]))
    editor.mapDocument((d) => {
      mapDocColors(d, mappingFn(map))
      mapThemeColors(d, mappingFn(map), ACCENT_SLOTS)
    })
    refresh()
  }

  const SECTION = 'section'
</script>

<div class="panel">
  <div class="gap-below {SECTION}">{t('Used in this design')}</div>
  {#if colors.length === 0}
    <p class="empty">{t('No colors yet')}</p>
  {:else}
    <div class="used">
      {#each colors.slice(0, 24) as c (c)}
        <ColorPickerPopover
          label="Replace this color everywhere"
          command="toolbar.page.Colors"
          value={live[c] ?? c}
          onChange={(fill) => {
            if (typeof fill !== 'string') return
            const from = colorKey(live[c] ?? c) ?? c
            live[c] = fill
            editor.mapDocument(
              (d) => {
                mapDocColors(d, replaceColorFn(from, fill))
                // a theme slot of this colour moves with it
                mapThemeColors(d, replaceColorFn(from, fill))
              },
              { transient: true },
            )
          }}
        />
      {/each}
    </div>
  {/if}
  <p class="hint">
    {t('Click a swatch to change that color on every page.')}
  </p>

  <div class="palette-head">
    <span class={SECTION}>{t('Try a palette')}</span>
    <button
      type="button"
      onclick={shuffle}
      title={t('Shuffle accent colors')}
      data-command="toolbar.recolor.Shuffle"
      class="shuffle"
    >
      <Icon icon={Shuffle} size={12} />
      {t('Shuffle')}
    </button>
  </div>
  <div class="gap-below">
    <Segmented
      options={[
        { value: 'whole', label: t('Whole design'), command: 'toolbar.recolor.Whole design' },
        { value: 'accents', label: t('Accents only'), command: 'toolbar.recolor.Accents only' },
      ]}
      value={mode}
      onChange={(m) => (mode = m)}
    />
  </div>
  <div class="palettes">
    {#each PRESET_PALETTES as p (p.name)}
      <button
        type="button"
        title={t(p.name)}
        data-command="toolbar.page.Colors"
        data-palette={p.name}
        onclick={() => applyPalette(p.colors)}
        class="palette"
      >
        <span class="swatches">
          {#each p.colors as c (c)}
            <span class="swatch" style:background={c}></span>
          {/each}
        </span>
        <span class="palette-name">{t(p.name)}</span>
      </button>
    {/each}
  </div>
  <p class="hint">
    {mode === 'whole'
      ? t('Backgrounds follow the palette and text stays readable. Images keep their own colors.')
      : t('Palettes swap the accent colors and keep light and dark neutrals for legibility.')}
  </p>
</div>

<style>
  .panel {
    padding: 0.75rem;
  }

  .gap-below {
    margin-bottom: 0.5rem;
  }

  .empty {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-400);
  }

  .used {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }

  .hint {
    margin-top: 0.5rem;
    font-size: 11px;
    line-height: 1.375;
    color: var(--color-ink-400);
  }

  .palette-head {
    margin-top: 1rem;
    margin-bottom: 0.5rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .shuffle {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.375rem;
    padding-inline: 0.375rem;
    padding-block: 0.125rem;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .shuffle:hover {
      background-color: var(--color-brand-50);
    }
  }

  .palettes {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .palette {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-100);
    padding: 0.375rem;
    text-align: left;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .palette:hover {
      border-color: var(--color-brand-300);
      background-color: color-mix(in oklab, var(--color-brand-50) 40%, transparent);
    }
  }

  .swatches {
    display: flex;
    overflow: hidden;
    border-radius: 0.375rem;
  }

  .swatch {
    height: 1.25rem;
    width: 0.875rem;
  }

  .palette-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    font-weight: 500;
    color: var(--color-ink-600);
  }

  .section {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }
</style>
