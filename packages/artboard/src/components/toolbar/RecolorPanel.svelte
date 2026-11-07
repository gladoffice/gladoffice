<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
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
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '../ui/Icon.svelte'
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
      if (mode === 'whole') fixTextContrast(d, extendedPalette(palette))
    })
    refresh()
  }

  const shuffle = () => {
    const accents = designPalette(editor.doc).filter((c) => !isNeutral(c))
    if (accents.length < 2) return
    const map = new Map(accents.map((c, i) => [c, accents[(i + 1) % accents.length]]))
    editor.mapDocument((d) => mapDocColors(d, mappingFn(map)))
    refresh()
  }

  const SECTION = 'text-[11px] font-semibold uppercase tracking-wide text-ink-400'
</script>

<div class="p-3">
  <div class="mb-2 {SECTION}">{t('Used in this design')}</div>
  {#if colors.length === 0}
    <p class="text-xs text-ink-400">{t('No colors yet')}</p>
  {:else}
    <div class="flex flex-wrap gap-1.5">
      {#each colors.slice(0, 24) as c (c)}
        <ColorPickerPopover
          label="Replace this color everywhere"
          value={live[c] ?? c}
          onChange={(fill) => {
            if (typeof fill !== 'string') return
            const from = colorKey(live[c] ?? c) ?? c
            live[c] = fill
            editor.mapDocument((d) => mapDocColors(d, replaceColorFn(from, fill)), {
              transient: true,
            })
          }}
        />
      {/each}
    </div>
  {/if}
  <p class="mt-2 text-[11px] leading-snug text-ink-400">
    {t('Click a swatch to change that color on every page.')}
  </p>

  <div class="mb-2 mt-4 flex items-center justify-between">
    <span class={SECTION}>{t('Try a palette')}</span>
    <button
      type="button"
      onclick={shuffle}
      title={t('Shuffle accent colors')}
      class="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-brand-600 hover:bg-brand-50"
    >
      <Icon icon={Shuffle} size={12} />
      {t('Shuffle')}
    </button>
  </div>
  <div class="mb-2">
    <Segmented
      options={[
        { value: 'whole', label: t('Whole design') },
        { value: 'accents', label: t('Accents only') },
      ]}
      value={mode}
      onChange={(m) => (mode = m)}
    />
  </div>
  <div class="grid grid-cols-2 gap-1.5">
    {#each PRESET_PALETTES as p (p.name)}
      <button
        type="button"
        title={t(p.name)}
        onclick={() => applyPalette(p.colors)}
        class="group flex items-center gap-2 rounded-lg border border-ink-100 p-1.5 text-left transition-colors hover:border-brand-300 hover:bg-brand-50/40"
      >
        <span class="flex overflow-hidden rounded-md">
          {#each p.colors as c (c)}
            <span class="h-5 w-3.5" style:background={c}></span>
          {/each}
        </span>
        <span class="truncate text-[11px] font-medium text-ink-600">{t(p.name)}</span>
      </button>
    {/each}
  </div>
  <p class="mt-2 text-[11px] leading-snug text-ink-400">
    {mode === 'whole'
      ? t('Backgrounds follow the palette and text stays readable. Images keep their own colors.')
      : t('Palettes swap the accent colors and keep light and dark neutrals for legibility.')}
  </p>
</div>
