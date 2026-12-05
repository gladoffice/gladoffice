<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts" module>
  import { COLOUR_NAMES, type ColourName } from '@gladoffice/platform/picture-colours.mjs'

  /**
   * Each colour drawn in a typical shade of it: the colour the filter stands for (data, the
   * same in light and dark), never chrome. Moved from the image library browser's swatches.
   */
  const SHADES: Record<ColourName, string> = {
    red: '#d62828',
    orange: '#f28c28',
    yellow: '#f2d028',
    green: '#3a9d3a',
    teal: '#2a9d8f',
    blue: '#2f5da8',
    purple: '#7b3fa0',
    pink: '#e86fa6',
    brown: '#6b4226',
    black: '#111111',
    white: '#f7f7f2',
    grey: '#8a8a8a',
  }

  /** a swatch as the menu's option icon: a circle in the shade, ringed in the text colour */
  const swatchIcon = (id: ColourName | '') =>
    `<svg class="gallery-colour-swatch" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="7" cy="7" r="6" fill="${
      id ? SHADES[id] : 'none'
    }" stroke="currentColor" stroke-opacity="${id ? 0.35 : 0.6}"${
      id ? '' : ' stroke-dasharray="2 2"'
    }/></svg>`
</script>

<script lang="ts">
  /**
   * The libraries' Color filter (docs/spec/gallery-frame.md, Color): a dropdown in the gallery
   * filters' look, Any color first, then the twelve colours, each a swatch and its name; closed,
   * it shows the choice the same way. The shared menu (`MenuSelect`) gives the keyboard. Its
   * strings are its own, in every language (`../strings-colours.ts`).
   */
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { uiLang } from '@gladoffice/i18n/lazy-strings'
  import MenuSelect from './MenuSelect.svelte'
  import { COLOUR_LABELS } from '../strings-colours'

  let {
    value = $bindable(''),
    lang,
  }: {
    /** the chosen colour name (`COLOUR_NAMES`); '' is Any color */
    value?: string
    /** the interface language */
    lang: string
  } = $props()

  const labels = $derived(COLOUR_LABELS[uiLang(lang)] ?? COLOUR_LABELS.en)
  const chosen = $derived(
    (COLOUR_NAMES as readonly string[]).includes(value) ? (value as ColourName) : '',
  )
  const name = (id: ColourName | '') => (id ? labels[id] : labels.anyColor)
</script>

<span class="gallery-colour-select gladoffice-form" data-gallery-colour={chosen}>
  <MenuSelect
    label={labels.color}
    tip={labels.color}
    value={chosen}
    emptyIsOption
    valueText={name(chosen)}
    picker
    options={() =>
      (['', ...COLOUR_NAMES] as const).map((id) => ({
        value: id,
        label: name(id),
        icon: swatchIcon(id),
      }))}
    onPick={(id) => (value = id)}
    ><span class="gallery-colour-chosen"
      >{@html trustedHtml(swatchIcon(chosen))}<span>{name(chosen)}</span></span
    ></MenuSelect
  >
</span>

<style>
  /* the gallery filters' chip look (GalleryFilterSelect); the list is the shared menu */
  .gallery-colour-select {
    display: inline-flex;
    max-width: 100%;
    min-width: 0;
  }
  .gallery-colour-select :global(.menu-select > button) {
    gap: 0.375rem;
    cursor: pointer;
    border-radius: 0.75rem;
    border: 1px solid var(--color-ink-200, var(--border-strong));
    background-color: var(--color-surface, var(--surface));
    padding-inline: 0.75rem;
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-700, var(--text));
  }
  .gallery-colour-select :global(.menu-select > button:focus-visible) {
    border-color: var(--color-brand-400, var(--accent, var(--brand-wordmark)));
  }
  .gallery-colour-chosen {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
  }
  .gallery-colour-select :global(.gallery-colour-swatch) {
    flex: none;
  }
  .gallery-colour-select :global(.menu-select-drop) {
    font-size: 0.75rem;
  }
</style>
