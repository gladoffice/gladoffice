<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { Pipette, Plus, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { documentColors, DEFAULT_SWATCHES, formatColor, parseColor } from '../../utils/color'
  import { fillToCss, gradientVariation, isGradient, VARIATION_DIRECTIONS } from '../../utils/fills'
  import { clamp } from '../../utils/geometry'
  import {
    type BackgroundImage,
    type Fill,
    type GradientFill,
    type PatternFill,
    type SketchFill,
  } from '../../types'
  import { loadTextures, textureBase, textureSpec } from '../../textures'
  import { designScale } from '../actions'
  import Segmented from '../ui/Segmented.svelte'
  import TexturePicker from './TexturePicker.svelte'
  import SketchFillPicker from './SketchFillPicker.svelte'
  import { PATTERNS, patternName } from '../../utils/patternNames'
  import { patternPath } from '../../utils/patterns'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import HexAlphaPicker from './HexAlphaPicker.svelte'
  import HexField from '@gladoffice/ui/svelte/HexField.svelte'
  import { resolveKind } from '../../export/html/kind'
  import { themeOf } from '../../utils/theme'
  import { themeColorGrid, type ThemeShade } from '../../utils/themeColors'
  import type { ThemeColorSlot } from '../../types'

  /**
   * Color (and optional gradient) picker. Continuous drags are folded into a
   * single undo step via the surrounding gesture.
   */
  let {
    value,
    onChange,
    allowGradient,
    pattern = null,
    onPattern,
    texture = null,
    onTexture,
    sketch = null,
    onSketch,
  }: {
    value: Fill
    onChange: (fill: Fill) => void
    allowGradient: boolean
    /** a shape's pattern fill; with `onPattern` the picker offers PowerPoint's patterns */
    pattern?: PatternFill | null
    onPattern?: (pattern: PatternFill | null) => void
    /** a procedural texture fill; with `onTexture` the picker offers the Texture tab */
    texture?: BackgroundImage | null
    onTexture?: (image: BackgroundImage | null, transient?: boolean) => void
    /** a hand-drawn fill; with `onSketch` the picker offers the Sketch tab */
    sketch?: SketchFill | null
    /** `keep`: a shape that already has a hand-drawn fill keeps its own */
    onSketch?: (sketch: SketchFill | null, transient?: boolean, keep?: boolean) => void
  } = $props()

  const gradient = $derived(isGradient(value) ? value : null)
  const solidColor = $derived(
    gradient ? (gradient.stops[0]?.color ?? '#5b6cf4') : (value as string),
  )
  let tab = $state<'solid' | 'gradient' | 'pattern' | 'texture' | 'sketch'>(
    untrack(() =>
      texture?.texture
        ? 'texture'
        : pattern
          ? 'pattern'
          : sketch
            ? 'sketch'
            : isGradient(value)
              ? 'gradient'
              : 'solid',
    ),
  )
  const TABS = $derived([
    'solid' as const,
    'gradient' as const,
    ...(onPattern ? (['pattern'] as const) : []),
    ...(onTexture ? (['texture'] as const) : []),
    ...(onSketch ? (['sketch'] as const) : []),
  ])
  /** the Texture tab: a texture made at once, paper grain over the fill */
  const switchToTexture = async () => {
    tab = 'texture'
    if (texture?.texture) return
    const gen = await loadTextures()
    // the user may have left the tab (or the picker) while the chunk loaded
    if (!alive || tab !== 'texture' || texture?.texture) return
    onTexture?.(gen.textureFill(textureSpec('paper', textureBase(value)), designScale()))
  }
  let alive = true
  onDestroy(() => (alive = false))
  /** Make shades from this colour: how many steps */
  let rampSteps = $state(7)
  const ramps = $derived(editor.doc.ramps ?? [])
  /** the pattern colour the picker edits: its foreground or its background */
  let side = $state<'fg' | 'bg'>('fg')
  const switchToPattern = () => {
    tab = 'pattern'
    if (!pattern) onPattern?.({ preset: PATTERNS[0]!, fg: solidColor, bg: '#ffffff' })
  }
  /** the colour picked: the pattern's side being edited, else the fill */
  const pick = (c: string) =>
    tab === 'pattern' && pattern ? onPattern?.({ ...pattern, [side]: c }) : onChange(c)
  let stopIndex = $state(0)
  /** the colour PowerPoint's gradient variations are made from: the one the picker opened with */
  const variationBase = untrack(() => solidColor)
  const DIRECTIONS = [
    'down',
    'right',
    'up',
    'left',
  ] as const satisfies readonly (keyof typeof VARIATION_DIRECTIONS)[]
  const VARIATIONS = (['light', 'dark'] as const).flatMap((tone) =>
    DIRECTIONS.map((direction) => ({ tone, direction })),
  )
  const docColors = $derived(documentColors(editor.doc))
  /** a deck's theme colours with PowerPoint's tints and shades */
  const themeGrid = $derived(
    resolveKind(editor.doc) === 'deck' ? themeColorGrid(themeOf(editor.doc)) : [],
  )
  const SLOT_NAMES: Partial<Record<ThemeColorSlot, string>> = {
    lt1: 'Background 1',
    dk1: 'Text 1',
    lt2: 'Background 2',
    dk2: 'Text 2',
  }
  const slotName = (slot: ThemeColorSlot) =>
    SLOT_NAMES[slot] ? t(SLOT_NAMES[slot]) : t('Accent {n}', { n: slot.slice(6) })
  const shadeName = (slot: ThemeColorSlot, shade: ThemeShade) =>
    shade.kind === 'lighter'
      ? t('{color}, Lighter {percent}%', { color: slotName(slot), percent: shade.percent })
      : t('{color}, Darker {percent}%', { color: slotName(slot), percent: shade.percent })
  const canEyeDrop = typeof window !== 'undefined' && 'EyeDropper' in window

  const switchToGradient = () => {
    tab = 'gradient'
    if (!gradient) {
      onChange({
        type: 'linear',
        angle: 135,
        stops: [
          { color: solidColor, offset: 0 },
          { color: shiftColor(solidColor), offset: 1 },
        ],
      })
    }
  }

  const updateGradient = (patch: Partial<GradientFill>) => {
    if (gradient) onChange({ ...gradient, ...patch })
  }

  const updateStop = (i: number, patch: Partial<GradientFill['stops'][number]>) =>
    updateGradient({ stops: gradient!.stops.map((s, j) => (j === i ? { ...s, ...patch } : s)) })

  const eyeDrop = async () => {
    try {
      const EyeDropper = (
        window as unknown as { EyeDropper: new () => { open(): Promise<{ sRGBHex: string }> } }
      ).EyeDropper
      onChange((await new EyeDropper().open()).sRGBHex)
    } catch {
      /* cancelled */
    }
  }

  /** Any stored color (#hex, rgb(), rgba(), transparent) as hex for the picker */
  function normalizeHex(c: string): string {
    if (c === 'transparent') return '#ffffff00'
    const parsed = parseColor(c)
    return parsed ? formatColor(parsed) : '#5b6cf4'
  }

  /** A pleasant second gradient stop derived from the first */
  function shiftColor(hex: string): string {
    const m = hex.replace('#', '')
    if (m.length < 6) return '#8c52ff'
    const r = parseInt(m.slice(0, 2), 16)
    const g = parseInt(m.slice(2, 4), 16)
    const b = parseInt(m.slice(4, 6), 16)
    const to = (v: number) => Math.round(v).toString(16).padStart(2, '0')
    return `#${to(clamp(r * 0.55 + 40, 0, 255))}${to(clamp(g * 0.55 + 10, 0, 255))}${to(clamp(b * 0.7 + 70, 0, 255))}`
  }
</script>

{#snippet swatches(colors: string[])}
  <div class="swatches">
    {#each colors as c (c)}
      <button type="button" title={c} class="artboard-checker swatch" onclick={() => pick(c)}>
        <span class="swatch-fill" style:background={c}></span>
      </button>
    {/each}
  </div>
{/snippet}

<div
  role="presentation"
  class="picker"
  onpointerdowncapture={() => editor.beginGesture()}
  onpointerupcapture={() => editor.endGesture()}
>
  {#if allowGradient}
    <div class="tabs">
      {#each TABS as mode (mode)}
        <button
          type="button"
          data-fill-tab={mode}
          class="tab"
          class:on={tab === mode}
          aria-pressed={tab === mode}
          onclick={() => {
            // another kind of fill replaces the texture or the hand-drawn fill
            if (mode !== 'texture' && texture?.texture) onTexture?.(null)
            if (mode !== 'sketch' && sketch) onSketch?.(null)
            if (mode === 'sketch') {
              tab = 'sketch'
              // a hachure fill with the defaults (or the one shown) for every selected shape
              // without one; the owner gives each a solid colour of its own so it draws
              // (utils/sketchFill.ts, sketchInk), and a shape that has one keeps it
              onSketch?.(sketch ?? { style: 'hachure' }, false, true)
            } else if (mode === 'texture') void switchToTexture()
            else if (mode === 'gradient') switchToGradient()
            else if (mode === 'pattern') switchToPattern()
            else {
              tab = 'solid'
              onChange(pattern ? pattern.fg : solidColor)
            }
          }}
        >
          {t(mode)}
        </button>
      {/each}
    </div>
  {/if}

  {#if tab === 'sketch' && sketch && onSketch}
    <!-- the hand-drawn fill's style and numbers; its colour is the solid colour below -->
    <SketchFillPicker {sketch} color={solidColor} onChange={onSketch} />
    <div class="section">{t('Color')}</div>
  {/if}
  {#if tab === 'texture' && onTexture}
    <TexturePicker image={texture} base={textureBase(value)} onChange={onTexture} />
  {:else if tab === 'pattern' && pattern}
    <!-- PowerPoint's Pattern fill: its 48 patterns, then the foreground or background -->
    <div class="swatches" data-patterns>
      {#each PATTERNS as preset (preset)}
        <button
          type="button"
          data-pattern={preset}
          title={patternName(preset)}
          aria-label={patternName(preset)}
          aria-pressed={pattern.preset === preset}
          class="pattern"
          class:on={pattern.preset === preset}
          onclick={() => onPattern?.({ ...pattern, preset })}
        >
          <svg viewBox="0 0 16 16" class="pattern-art" aria-hidden="true">
            <defs>
              <pattern
                id="artboard-pattern-{preset}"
                patternUnits="userSpaceOnUse"
                width="8"
                height="8"
              >
                <rect width="8" height="8" fill={pattern.bg} />
                <path d={patternPath(preset)} fill={pattern.fg} shape-rendering="crispEdges" />
              </pattern>
            </defs>
            <rect width="16" height="16" fill="url(#artboard-pattern-{preset})" />
          </svg>
        </button>
      {/each}
    </div>
    <div class="sides">
      {#each ['fg', 'bg'] as const as which (which)}
        <button
          type="button"
          data-pattern-side={which}
          class="side"
          class:on={side === which}
          aria-pressed={side === which}
          onclick={() => (side = which)}
        >
          <span class="chip" style:background={pattern[which]}></span>
          {which === 'fg' ? t('Foreground') : t('Background')}
        </button>
      {/each}
    </div>
    <HexAlphaPicker color={normalizeHex(pattern[side])} onChange={pick} height={120} />
    <div class="hex-row">
      <span class="hex-label">HEX</span>
      <HexField
        class="hex-input"
        label="HEX"
        data-command="picker.hex-alpha.Color"
        color={normalizeHex(pattern[side])}
        onChange={pick}
      />
    </div>
  {:else if tab === 'solid' || !gradient}
    <HexAlphaPicker color={normalizeHex(solidColor)} {onChange} height={168} />
    <div class="hex-row">
      <span class="hex-label">HEX</span>
      <HexField
        class="hex-input"
        label="HEX"
        data-command="picker.hex-alpha.Color"
        color={normalizeHex(solidColor)}
        {onChange}
      />
      {#if canEyeDrop}
        <button
          type="button"
          title={t('Pick color from screen')}
          class="eye-drop"
          data-command="picker.color.Pick color from screen"
          onclick={eyeDrop}
        >
          <Icon icon={Pipette} size={13} />
        </button>
      {/if}
    </div>
    <!-- Shades: a ramp of this colour for the document (docs/spec/editors.md, Shades) -->
    <div class="controls">
      <button
        type="button"
        data-make-shades
        disabled={!parseColor(solidColor)}
        class="make-shades"
        onclick={() => editor.addRamp(solidColor, rampSteps)}
      >
        {t('Make shades from this color')}
      </button>
      <Segmented
        options={['5', '7', '9'].map((n) => ({
          value: n,
          label: n,
          title: t('{n} shades', { n }),
        }))}
        value={String(rampSteps)}
        onChange={(n) => (rampSteps = Number(n))}
      />
    </div>
  {:else}
    <!-- gradient preview + stops -->
    <div class="gradient-bar" style:background={fillToCss(gradient)}></div>
    <div class="controls">
      {#each gradient.stops as s, i (i)}
        <button
          type="button"
          class="stop"
          class:on={i === stopIndex}
          aria-pressed={i === stopIndex}
          style:background={s.color}
          onclick={() => (stopIndex = i)}
          title={t('Stop {n}', { n: i + 1 })}
        ></button>
      {/each}
      {#if gradient.stops.length < 4}
        <button
          type="button"
          class="add-stop"
          data-command="picker.color.Add stop"
          title={t('Add stop')}
          onclick={() =>
            updateGradient({
              stops: [...gradient.stops, { color: solidColor, offset: 0.5 }].sort(
                (a, b) => a.offset - b.offset,
              ),
            })}
        >
          <Icon icon={Plus} size={12} />
        </button>
      {/if}
      {#if gradient.stops.length > 2}
        <button
          type="button"
          class="remove-stop"
          data-command="picker.color.Remove stop"
          title={t('Remove stop')}
          onclick={() => {
            const stops = gradient.stops.filter((_, j) => j !== stopIndex)
            stopIndex = 0
            updateGradient({ stops })
          }}
        >
          <Icon icon={Trash2} size={12} />
        </button>
      {/if}
    </div>

    <div class="stop-color">
      <HexAlphaPicker
        color={normalizeHex(gradient.stops[stopIndex]?.color ?? '#000')}
        onChange={(c) => updateStop(stopIndex, { color: c })}
        height={140}
      />
    </div>

    <div class="slider-row">
      <span>{t('Position')}</span>
      <input
        type="range"
        min="0"
        max="100"
        aria-label={t('Position')}
        value={Math.round((gradient.stops[stopIndex]?.offset ?? 0) * 100)}
        class="slider artboard-range"
        oninput={(e) =>
          updateStop(stopIndex, { offset: clamp(parseInt(e.currentTarget.value) / 100, 0, 1) })}
      />
    </div>

    <div class="slider-row tight">
      <span>{t('Angle')}</span>
      <input
        type="range"
        min="0"
        max="360"
        aria-label={t('Angle')}
        value={gradient.angle}
        disabled={gradient.type === 'radial'}
        class="slider artboard-range"
        oninput={(e) => updateGradient({ angle: parseInt(e.currentTarget.value) })}
      />
      <button
        type="button"
        class="radial-toggle"
        data-command="picker.color.Radial"
        class:on={gradient.type === 'radial'}
        aria-pressed={gradient.type === 'radial'}
        onclick={() => updateGradient({ type: gradient.type === 'radial' ? 'linear' : 'radial' })}
      >
        {t('Radial')}
      </button>
    </div>

    <!-- PowerPoint's Light and Dark Variations, four directions each -->
    <div class="section">{t('Variations')}</div>
    <div class="swatches" data-gradient-variations>
      {#each VARIATIONS as v (v.tone + v.direction)}
        {@const fill = gradientVariation(variationBase, v.tone, v.direction)}
        <button
          type="button"
          data-gradient-variation="{v.tone}-{v.direction}"
          title="{v.tone === 'light' ? t('Light variation') : t('Dark variation')}: {t(
            v.direction,
          )}"
          class="swatch"
          style:background={fillToCss(fill)}
          onclick={() => onChange(fill)}
        ></button>
      {/each}
    </div>
  {/if}

  <!-- the swatches pick a colour fill; the Texture tab has colours of its own -->
  {#if tab !== 'texture'}
    {#if themeGrid.length}
      <!-- PowerPoint's Theme Colors: each column a theme colour over its five variations -->
      <div class="section">{t('Theme colors')}</div>
      <div class="theme-colors" data-theme-colors>
        {#each themeGrid as column (column.slot)}
          <div class="theme-column">
            {#each column.colors as c, i (i)}
              <button
                type="button"
                data-theme-color="{column.slot}-{i}"
                title={i === 0
                  ? slotName(column.slot)
                  : shadeName(column.slot, column.shades[i - 1]!)}
                aria-label={i === 0
                  ? slotName(column.slot)
                  : shadeName(column.slot, column.shades[i - 1]!)}
                class="theme-swatch"
                class:first={i === 0}
                style:background={c}
                onclick={() => pick(c)}
              ></button>
            {/each}
          </div>
        {/each}
      </div>
    {/if}

    {#if ramps.length > 0}
      <div class="section">{t('Shades')}</div>
      <div class="ramps" data-ramps>
        {#each ramps as ramp (ramp.base)}
          <div class="ramp" data-ramp={ramp.base}>
            {#each ramp.colors as c, i (i)}
              <button
                type="button"
                title={c}
                aria-label={c}
                class="shade"
                style:background={c}
                onclick={() => pick(c)}
              ></button>
            {/each}
          </div>
        {/each}
      </div>
    {/if}

    {#if docColors.length > 0}
      <div class="section">{t('Document colors')}</div>
      {@render swatches(docColors)}
    {/if}

    <div class="section">{t('Default')}</div>
    {@render swatches(DEFAULT_SWATCHES)}
  {/if}
</div>

<style>
  .swatches {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .swatch {
    height: 1.5rem;
    width: 1.5rem;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: color-mix(in oklab, var(--color-ink-200) 70%, transparent);
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .swatch:hover {
      scale: 110% 110%;
    }
  }

  .swatch-fill {
    display: block;
    height: 100%;
    width: 100%;
    border-radius: 5px;
  }

  .picker {
    padding: 0.75rem;
  }

  .tabs {
    margin-bottom: 0.75rem;
    display: flex;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
    padding: 0.125rem;
  }

  .tab {
    flex: 1;
    border-radius: 0.375rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    text-transform: capitalize;
  }

  .tab,
  .side {
    color: var(--color-ink-500);
  }

  .tab.on,
  .side.on {
    background-color: var(--color-surface);
    color: var(--color-ink-900);
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }

  .pattern {
    height: 1.5rem;
    width: 1.5rem;
    overflow: hidden;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: color-mix(in oklab, var(--color-ink-200) 70%, transparent);
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .pattern:hover {
      scale: 110% 110%;
    }
  }

  .pattern.on {
    border-color: var(--color-brand-500);
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .pattern-art {
    display: block;
    height: 100%;
    width: 100%;
  }

  .sides {
    margin-top: 0.75rem;
    margin-bottom: 0.5rem;
    display: flex;
    border-radius: 0.5rem;
    background-color: var(--color-ink-100);
    padding: 0.125rem;
  }

  .side {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    border-radius: 0.375rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
  }

  .chip {
    height: 0.75rem;
    width: 0.75rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
  }

  .hex-row {
    margin-top: 0.5rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .hex-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-400);
  }

  .hex-row :global(.hex-input) {
    width: 100%;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    text-transform: uppercase;
    outline-style: none;
  }

  .hex-row :global(.hex-input:focus) {
    border-color: var(--color-brand-400);
  }

  .eye-drop {
    display: flex;
    height: 1.75rem;
    width: 2rem;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    color: var(--color-ink-600);
  }

  @media (hover: hover) {
    .eye-drop:hover {
      background-color: var(--color-ink-50);
    }
  }

  .controls {
    margin-top: 0.5rem;
    display: flex;
    align-items: center;
    gap: 0.375rem;
  }

  .make-shades {
    height: 1.75rem;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .make-shades:hover {
      background-color: var(--color-ink-50);
    }
  }

  .gradient-bar {
    height: 2.5rem;
    width: 100%;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
  }

  .stop {
    height: 1.5rem;
    width: 1.5rem;
    border-radius: calc(infinity * 1px);
    border-style: solid;
    border-width: 2px;
    border-color: var(--color-surface);
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }

  .stop.on {
    border-color: var(--color-brand-500);
  }

  .add-stop {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border-radius: calc(infinity * 1px);
    border-style: dashed;
    border-width: 1px;
    border-color: var(--color-ink-300);
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .add-stop:hover {
      color: var(--color-ink-700);
    }
  }

  .remove-stop {
    margin-left: auto;
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.5rem;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .remove-stop:hover {
      color: var(--color-danger);
    }
  }

  .stop-color {
    margin-top: 0.5rem;
  }

  .slider-row {
    margin-top: 0.5rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .slider-row.tight {
    margin-top: 0.25rem;
  }

  .slider {
    flex: 1;
  }

  .radial-toggle {
    border-radius: 0.375rem;
    padding-inline: 0.375rem;
    padding-block: 0.125rem;
    font-weight: 600;
    background-color: var(--color-ink-100);
    color: var(--color-ink-500);
  }

  .radial-toggle.on {
    background-color: var(--color-brand-50);
    color: var(--color-brand-600);
  }

  .theme-colors {
    display: grid;
    grid-template-columns: repeat(10, minmax(0, 1fr));
    column-gap: 0.25rem;
  }

  .theme-column {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .theme-swatch {
    height: 1rem;
    width: 100%;
    border-style: solid;
    border-width: 1px;
    border-color: color-mix(in oklab, var(--color-ink-200) 70%, transparent);
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .theme-swatch:hover {
      scale: 110% 110%;
    }
  }

  .theme-swatch.first {
    margin-bottom: 0.25rem;
    border-radius: 0.25rem;
  }

  .ramps {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .ramp {
    display: flex;
    gap: 1px;
  }

  .shade {
    height: 1.25rem;
    flex: 1;
    border-style: solid;
    border-width: 1px;
    border-color: color-mix(in oklab, var(--color-ink-200) 70%, transparent);
    transition-property: transform, translate, scale, rotate;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  .shade:first-child {
    border-top-left-radius: 0.375rem;
    border-bottom-left-radius: 0.375rem;
  }

  .shade:last-child {
    border-top-right-radius: 0.375rem;
    border-bottom-right-radius: 0.375rem;
  }

  @media (hover: hover) {
    .shade:hover {
      scale: 110% 110%;
    }
  }

  .section {
    margin-top: 0.75rem;
    margin-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }
</style>
