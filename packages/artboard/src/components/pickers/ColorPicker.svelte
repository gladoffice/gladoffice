<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { Pipette, Plus, Trash2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { documentColors, DEFAULT_SWATCHES, formatColor, parseColor } from '../../utils/color'
  import { fillToCss, gradientVariation, isGradient, VARIATION_DIRECTIONS } from '../../utils/fills'
  import { clamp } from '../../utils/geometry'
  import type { BackgroundImage, Fill, GradientFill, PatternFill } from '../../types'
  import { loadTextures, textureBase, textureSpec } from '../../textures'
  import { designScale } from '../actions'
  import Segmented from '../ui/Segmented.svelte'
  import TexturePicker from './TexturePicker.svelte'
  import { PATTERNS, patternName } from '../../utils/patternNames'
  import { patternPath } from '../../utils/patterns'
  import Icon from '../ui/Icon.svelte'
  import HexAlphaPicker from './HexAlphaPicker.svelte'
  import HexInput from './HexInput.svelte'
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
  } = $props()

  const gradient = $derived(isGradient(value) ? value : null)
  const solidColor = $derived(
    gradient ? (gradient.stops[0]?.color ?? '#5b6cf4') : (value as string),
  )
  let tab = $state<'solid' | 'gradient' | 'pattern' | 'texture'>(
    untrack(() =>
      texture?.texture ? 'texture' : pattern ? 'pattern' : isGradient(value) ? 'gradient' : 'solid',
    ),
  )
  const TABS = $derived([
    'solid' as const,
    'gradient' as const,
    ...(onPattern ? (['pattern'] as const) : []),
    ...(onTexture ? (['texture'] as const) : []),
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

  const SECTION = 'mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-400'
</script>

{#snippet swatches(colors: string[])}
  <div class="grid grid-cols-8 gap-1.5">
    {#each colors as c (c)}
      <button
        type="button"
        title={c}
        class="artboard-checker h-6 w-6 rounded-md border border-ink-200/70 transition-transform hover:scale-110"
        onclick={() => pick(c)}
      >
        <span class="block h-full w-full rounded-[5px]" style:background={c}></span>
      </button>
    {/each}
  </div>
{/snippet}

<div
  role="presentation"
  class="p-3"
  onpointerdowncapture={() => editor.beginGesture()}
  onpointerupcapture={() => editor.endGesture()}
>
  {#if allowGradient}
    <div class="mb-3 flex rounded-lg bg-ink-100 p-0.5">
      {#each TABS as mode (mode)}
        <button
          type="button"
          data-fill-tab={mode}
          class="flex-1 rounded-md py-1 text-xs font-semibold capitalize {tab === mode
            ? 'bg-surface text-ink-900 shadow-sm'
            : 'text-ink-500'}"
          onclick={() => {
            // another kind of fill replaces the texture
            if (mode !== 'texture' && texture?.texture) onTexture?.(null)
            if (mode === 'texture') void switchToTexture()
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

  {#if tab === 'texture' && onTexture}
    <TexturePicker image={texture} base={textureBase(value)} onChange={onTexture} />
  {:else if tab === 'pattern' && pattern}
    <!-- PowerPoint's Pattern fill: its 48 patterns, then the foreground or background -->
    <div class="grid grid-cols-8 gap-1.5" data-patterns>
      {#each PATTERNS as preset (preset)}
        <button
          type="button"
          data-pattern={preset}
          title={patternName(preset)}
          aria-label={patternName(preset)}
          aria-pressed={pattern.preset === preset}
          class="h-6 w-6 overflow-hidden rounded-md border transition-transform hover:scale-110 {pattern.preset ===
          preset
            ? 'border-brand-500 ring-2 ring-brand-300'
            : 'border-ink-200/70'}"
          onclick={() => onPattern?.({ ...pattern, preset })}
        >
          <svg viewBox="0 0 16 16" class="block h-full w-full" aria-hidden="true">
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
    <div class="mt-3 mb-2 flex rounded-lg bg-ink-100 p-0.5">
      {#each ['fg', 'bg'] as const as which (which)}
        <button
          type="button"
          data-pattern-side={which}
          class="flex flex-1 items-center justify-center gap-1.5 rounded-md py-1 text-xs font-semibold {side ===
          which
            ? 'bg-surface text-ink-900 shadow-sm'
            : 'text-ink-500'}"
          onclick={() => (side = which)}
        >
          <span class="h-3 w-3 rounded-sm border border-ink-200" style:background={pattern[which]}
          ></span>
          {which === 'fg' ? t('Foreground') : t('Background')}
        </button>
      {/each}
    </div>
    <HexAlphaPicker color={normalizeHex(pattern[side])} onChange={pick} height={120} />
    <div class="mt-2 flex items-center gap-2">
      <span class="text-xs font-medium text-ink-400">HEX</span>
      <HexInput color={normalizeHex(pattern[side])} onChange={pick} />
    </div>
  {:else if tab === 'solid' || !gradient}
    <HexAlphaPicker color={normalizeHex(solidColor)} {onChange} height={168} />
    <div class="mt-2 flex items-center gap-2">
      <span class="text-xs font-medium text-ink-400">HEX</span>
      <HexInput color={normalizeHex(solidColor)} {onChange} />
      {#if canEyeDrop}
        <button
          type="button"
          title={t('Pick color from screen')}
          class="flex h-7 w-8 shrink-0 items-center justify-center rounded-lg border border-ink-200 text-ink-600 hover:bg-ink-50"
          onclick={eyeDrop}
        >
          <Icon icon={Pipette} size={13} />
        </button>
      {/if}
    </div>
    <!-- Shades: a ramp of this colour for the document (docs/spec/editors.md, Shades) -->
    <div class="mt-2 flex items-center gap-1.5">
      <button
        type="button"
        data-make-shades
        disabled={!parseColor(solidColor)}
        class="h-7 flex-1 truncate rounded-lg border border-ink-200 px-2 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 disabled:opacity-40"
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
    <div
      class="h-10 w-full rounded-lg border border-ink-200"
      style:background={fillToCss(gradient)}
    ></div>
    <div class="mt-2 flex items-center gap-1.5">
      {#each gradient.stops as s, i (i)}
        <button
          type="button"
          class="h-6 w-6 rounded-full border-2 {i === stopIndex
            ? 'border-brand-500'
            : 'border-surface'} shadow"
          style:background={s.color}
          onclick={() => (stopIndex = i)}
          title={t('Stop {n}', { n: i + 1 })}
        ></button>
      {/each}
      {#if gradient.stops.length < 4}
        <button
          type="button"
          class="flex h-6 w-6 items-center justify-center rounded-full border border-dashed border-ink-300 text-ink-400 hover:text-ink-700"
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
          class="ml-auto flex h-6 w-6 items-center justify-center rounded-lg text-ink-400 hover:text-danger"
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

    <div class="mt-2">
      <HexAlphaPicker
        color={normalizeHex(gradient.stops[stopIndex]?.color ?? '#000')}
        onChange={(c) => updateStop(stopIndex, { color: c })}
        height={140}
      />
    </div>

    <div class="mt-2 flex items-center gap-2 text-xs text-ink-500">
      <span>{t('Position')}</span>
      <input
        type="range"
        min="0"
        max="100"
        value={Math.round((gradient.stops[stopIndex]?.offset ?? 0) * 100)}
        class="flex-1 accent-brand-600"
        oninput={(e) =>
          updateStop(stopIndex, { offset: clamp(parseInt(e.currentTarget.value) / 100, 0, 1) })}
      />
    </div>

    <div class="mt-1 flex items-center gap-2 text-xs text-ink-500">
      <span>{t('Angle')}</span>
      <input
        type="range"
        min="0"
        max="360"
        value={gradient.angle}
        disabled={gradient.type === 'radial'}
        class="flex-1 accent-brand-600 disabled:opacity-40"
        oninput={(e) => updateGradient({ angle: parseInt(e.currentTarget.value) })}
      />
      <button
        type="button"
        class="rounded-md px-1.5 py-0.5 font-semibold {gradient.type === 'radial'
          ? 'bg-brand-50 text-brand-600'
          : 'bg-ink-100 text-ink-500'}"
        onclick={() => updateGradient({ type: gradient.type === 'radial' ? 'linear' : 'radial' })}
      >
        {t('Radial')}
      </button>
    </div>

    <!-- PowerPoint's Light and Dark Variations, four directions each -->
    <div class={SECTION}>{t('Variations')}</div>
    <div class="grid grid-cols-8 gap-1.5" data-gradient-variations>
      {#each VARIATIONS as v (v.tone + v.direction)}
        {@const fill = gradientVariation(variationBase, v.tone, v.direction)}
        <button
          type="button"
          data-gradient-variation="{v.tone}-{v.direction}"
          title="{v.tone === 'light' ? t('Light variation') : t('Dark variation')}: {t(
            v.direction,
          )}"
          class="h-6 w-6 rounded-md border border-ink-200/70 transition-transform hover:scale-110"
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
      <div class={SECTION}>{t('Theme colors')}</div>
      <div class="grid grid-cols-10 gap-x-1" data-theme-colors>
        {#each themeGrid as column (column.slot)}
          <div class="flex flex-col gap-px">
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
                class="h-4 w-full border border-ink-200/70 transition-transform hover:scale-110 {i ===
                0
                  ? 'mb-1 rounded-sm'
                  : ''}"
                style:background={c}
                onclick={() => pick(c)}
              ></button>
            {/each}
          </div>
        {/each}
      </div>
    {/if}

    {#if ramps.length > 0}
      <div class={SECTION}>{t('Shades')}</div>
      <div class="flex flex-col gap-1" data-ramps>
        {#each ramps as ramp (ramp.base)}
          <div class="flex gap-px" data-ramp={ramp.base}>
            {#each ramp.colors as c, i (i)}
              <button
                type="button"
                title={c}
                aria-label={c}
                class="h-5 flex-1 border border-ink-200/70 transition-transform first:rounded-l-md last:rounded-r-md hover:scale-110"
                style:background={c}
                onclick={() => pick(c)}
              ></button>
            {/each}
          </div>
        {/each}
      </div>
    {/if}

    {#if docColors.length > 0}
      <div class={SECTION}>{t('Document colors')}</div>
      {@render swatches(docColors)}
    {/if}

    <div class={SECTION}>{t('Default')}</div>
    {@render swatches(DEFAULT_SWATCHES)}
  {/if}
</div>
