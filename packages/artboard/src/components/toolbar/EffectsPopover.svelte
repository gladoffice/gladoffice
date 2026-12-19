<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { Blend } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { ImageElement, Shadow, ShapeElement, TextElement } from '../../types'
  import { t } from '../../i18n'
  import { designScale } from '../actions'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import GestureSlider from '../ui/GestureSlider.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import Popover from '../ui/Popover.svelte'
  import Switch from '../ui/Switch.svelte'
  import { SHADOW_PRESETS, presetShadow, shadowOffset, shadowPolar } from '../../utils/shadow'
  import { formatColor, parseColor } from '../../utils/color'

  /**
   * One home for the looks the document model supports beyond fill and font:
   * drop shadow (text, shapes, images), text outline and highlight, image border.
   */
  type Styled = TextElement | ShapeElement | ImageElement

  let { els }: { els: Styled[] } = $props()

  const ids = $derived(els.map((e) => e.id))
  const first = $derived(els[0])
  const shadow = $derived(first.shadow)
  const text = $derived(first.type === 'text' ? first : null)
  const image = $derived(first.type === 'image' ? first : null)
  /** shapes and pictures take PowerPoint's glow, soft edges and reflection */
  const fx = $derived(first.type === 'shape' || first.type === 'image' ? first : null)
  const patchFx = (fn: (el: ShapeElement | ImageElement) => void, transient = false) =>
    editor.updateElements(
      ids,
      (el) => {
        if (el.type === 'shape' || el.type === 'image') fn(el)
      },
      { transient },
    )
  /** text, shapes and pictures take a glow (design-styles.md, Text glow) */
  const glow = $derived(first.glow)
  const patchGlow = (fn: (g: NonNullable<Styled['glow']>) => Styled['glow']) =>
    editor.updateElements(
      ids,
      (el) => {
        if ((el.type === 'text' || el.type === 'shape' || el.type === 'image') && el.glow)
          el.glow = fn(el.glow)
      },
      { transient: true },
    )
  /** the glow colour's alpha as a transparency, 0–100 % */
  const glowTransparency = $derived(
    glow ? Math.round((1 - (parseColor(glow.color)?.a ?? 1)) * 100) : 0,
  )
  const withTransparency = (color: string, pct: number) => {
    const rgba = parseColor(color)
    return rgba ? formatColor({ ...rgba, a: 1 - pct / 100 }) : color
  }
  const active = $derived(
    !!(
      shadow ||
      text?.strokeWidth ||
      text?.backgroundColor ||
      image?.borderWidth ||
      glow ||
      fx?.softEdge ||
      fx?.reflection
    ),
  )

  function defaultShadow(): Shadow {
    const k = designScale()
    return { x: 0, y: Math.round(8 * k), blur: Math.round(24 * k), color: '#00000059' }
  }

  /** PowerPoint's shadow gallery: outer and inner 3 × 3, then perspective */
  const GALLERY = [
    { label: 'Outer', keys: Object.keys(SHADOW_PRESETS).filter((k) => k.startsWith('outer')) },
    { label: 'Inner', keys: Object.keys(SHADOW_PRESETS).filter((k) => k.startsWith('inner')) },
    {
      label: 'Perspective',
      keys: Object.keys(SHADOW_PRESETS).filter((k) => k.startsWith('perspective')),
    },
  ] as const
  /** a tile's look: a small square with the preset's shadow, in the ink colour */
  function tileShadow(key: string): string {
    const p = SHADOW_PRESETS[key]!
    const tone = 'color-mix(in srgb, currentColor 55%, transparent)'
    const { x, y } = shadowOffset(Math.min(3, p.distance / 2) || 0, p.angle)
    if (p.inner) return `inset ${x}px ${y}px 4px ${tone}`
    if (p.sy !== undefined)
      return `${(p.kx ?? 0) > 0 ? -4 : (p.kx ?? 0) < 0 ? 4 : 0}px 6px 3px -2px ${tone}`
    return p.distance ? `${x}px ${y}px 3px ${tone}` : `0 0 4px 1px ${tone}`
  }
  const polar = $derived(shadow ? shadowPolar(shadow) : { distance: 0, angle: 0 })
  const setPolar = (p: Partial<{ distance: number; angle: number }>) =>
    setShadow(shadowOffset(p.distance ?? polar.distance, p.angle ?? polar.angle))
  /** PowerPoint's Size: the silhouette's scale (a ground shadow keeps its squash) */
  const setSize = (pct: number) =>
    patch<Styled>(
      null,
      (el) => {
        if (!el.shadow) return
        const sx = el.shadow.sx ?? 1
        const sy = el.shadow.sy ?? 1
        const size = pct / 100
        el.shadow = { ...el.shadow, sx: size, sy: sx ? (sy / sx) * size : size }
        if (el.shadow.sx === 1 && el.shadow.sy === 1) {
          delete el.shadow.sx
          delete el.shadow.sy
        }
      },
      true,
    )

  /** change every selected element that has the edited look */
  const patch = <T extends Styled>(
    type: T['type'] | null,
    fn: (el: T) => void,
    transient = false,
  ) =>
    editor.updateElements(
      ids,
      (el) => {
        if (type ? el.type === type : el.type !== 'line' && el.type !== 'group') fn(el as T)
      },
      { transient },
    )
  const setShadow = (p: Partial<Shadow>) =>
    patch<Styled>(
      null,
      (el) => {
        if (el.shadow) el.shadow = { ...el.shadow, ...p }
      },
      true,
    )
</script>

{#snippet section(title: string, on: boolean, onToggle: (on: boolean) => void, body?: Snippet)}
  <div class="section">
    <div class="spread">
      <span class="section-title">{title}</span>
      <Switch {on} onChange={onToggle} label={title} />
    </div>
    {#if on && body}<div class="section-body">{@render body()}</div>{/if}
  </div>
{/snippet}

{#snippet colorRow(label: string, value: string, onChange: (c: string) => void)}
  <div class="spread">
    <span class="row-label">{label}</span>
    <ColorPickerPopover
      {label}
      {value}
      onChange={(fill) => {
        if (typeof fill === 'string') onChange(fill)
      }}
    />
  </div>
{/snippet}

{#snippet sliderRow(
  label: string,
  value: number,
  min: number,
  max: number,
  onChange: (v: number) => void,
  step = 1,
)}
  <div>
    <div class="slider-head">
      <span class="slider-label">{label}</span>
      <span class="slider-value">{Math.round(value * 10) / 10}</span>
    </div>
    <GestureSlider {value} {min} {max} {step} {onChange} {label} />
  </div>
{/snippet}

{#snippet shadowBody()}
  {#if shadow}
    <div class="presets" data-shadow-presets>
      {#each GALLERY as group (group.label)}
        <span class="preset-group">{t(group.label)}</span>
        <div class="preset-row">
          {#each group.keys as key, i (key)}
            <button
              type="button"
              data-shadow-preset={key}
              title="{t(group.label)} {i + 1}"
              aria-label="{t(group.label)} {i + 1}"
              class="preset"
              style:box-shadow={tileShadow(key)}
              onclick={() =>
                patch<Styled>(
                  null,
                  (el) => (el.shadow = presetShadow(key, designScale(), el.shadow?.color)),
                )}
            ></button>
          {/each}
        </div>
      {/each}
    </div>
    {@render colorRow(t('Color'), shadow.color, (color) => setShadow({ color }))}
    {@render sliderRow(t('Size'), Math.round((shadow.sx ?? 1) * 100), 50, 200, setSize)}
    {@render sliderRow(t('Blur'), shadow.blur, 0, 120, (blur) => setShadow({ blur }))}
    {@render sliderRow(t('Distance'), polar.distance, 0, 200, (distance) => setPolar({ distance }))}
    {@render sliderRow(t('Angle'), polar.angle, 0, 359, (angle) => setPolar({ angle }))}
  {/if}
{/snippet}

{#snippet outlineBody()}
  {#if text?.strokeWidth}
    {@render colorRow(t('Color'), text.strokeColor ?? '#1f232d', (c) =>
      patch<TextElement>('text', (el) => (el.strokeColor = c), true),
    )}
    {@render sliderRow(
      t('Thickness'),
      text.strokeWidth,
      0.5,
      Math.max(12, Math.round(text.fontSize / 6)),
      (v) => patch<TextElement>('text', (el) => (el.strokeWidth = v), true),
      0.5,
    )}
  {/if}
{/snippet}

{#snippet highlightBody()}
  {#if text?.backgroundColor}
    {@render colorRow(t('Color'), text.backgroundColor, (c) =>
      patch<TextElement>('text', (el) => (el.backgroundColor = c), true),
    )}
  {/if}
{/snippet}

{#snippet glowBody()}
  {#if glow}
    {@render colorRow(t('Color'), glow.color, (color) =>
      patchGlow((g) => ({ ...g, color: withTransparency(color, glowTransparency) })),
    )}
    {@render sliderRow(t('Size'), glow.size, 1, 80, (size) => patchGlow((g) => ({ ...g, size })))}
    {@render sliderRow(t('Transparency'), glowTransparency, 0, 100, (pct) =>
      patchGlow((g) => ({ ...g, color: withTransparency(g.color, pct) })),
    )}
  {/if}
{/snippet}

{#snippet softEdgeBody()}
  {#if fx?.softEdge}
    {@render sliderRow(t('Size'), fx.softEdge, 1, 100, (v) =>
      patchFx((el) => (el.softEdge = v), true),
    )}
  {/if}
{/snippet}

{#snippet reflectionBody()}
  {#if fx?.reflection}
    {@render sliderRow(t('Size'), Math.round(fx.reflection.size * 100), 10, 100, (v) =>
      patchFx((el) => (el.reflection = { ...el.reflection!, size: v / 100 }), true),
    )}
    {@render sliderRow(t('Distance'), fx.reflection.distance, 0, 100, (distance) =>
      patchFx((el) => (el.reflection = { ...el.reflection!, distance }), true),
    )}
    {@render sliderRow(
      t('Transparency'),
      Math.round(fx.reflection.transparency * 100),
      0,
      100,
      (v) => patchFx((el) => (el.reflection = { ...el.reflection!, transparency: v / 100 }), true),
    )}
  {/if}
{/snippet}

{#snippet borderBody()}
  {#if image?.borderWidth}
    {@render colorRow(t('Color'), image.borderColor ?? '#ffffff', (c) =>
      patch<ImageElement>('image', (el) => (el.borderColor = c), true),
    )}
    {@render sliderRow(t('Thickness'), image.borderWidth, 1, 80, (v) =>
      patch<ImageElement>('image', (el) => (el.borderWidth = v), true),
    )}
  {/if}
{/snippet}

<Popover width={272}>
  {#snippet trigger(open)}
    <button
      type="button"
      data-toolbar-effects
      data-command="toolbar.effects.Effects"
      title={t('Effects: shadow, outline, highlight')}
      class="artboard-tool-btn {active ? 'active' : ''} {open ? 'open' : ''}"
    >
      <Icon icon={Blend} size={14} />
      {t('Effects')}
    </button>
  {/snippet}
  {#snippet children()}
    <div class="sections">
      {@render section(
        t('Shadow'),
        !!shadow,
        (on) => patch<Styled>(null, (el) => (el.shadow = on ? defaultShadow() : undefined)),
        shadowBody,
      )}
      {#if text}
        {@render section(
          t('Outline'),
          !!text.strokeWidth,
          (on) =>
            patch<TextElement>('text', (el) => {
              el.strokeWidth = on ? Math.max(1, Math.round(el.fontSize / 24)) : undefined
              el.strokeColor = on ? (el.strokeColor ?? '#1f232d') : el.strokeColor
            }),
          outlineBody,
        )}
        {@render section(
          t('Highlight'),
          !!text.backgroundColor,
          (on) =>
            patch<TextElement>('text', (el) => (el.backgroundColor = on ? '#ffde59' : undefined)),
          highlightBody,
        )}
      {/if}
      {#if text || fx}
        {@render section(
          t('Glow'),
          !!glow,
          (on) =>
            patch<Styled>(null, (el) => {
              if (on) el.glow = { color: '#4472c499', size: Math.round(10 * designScale()) }
              else delete el.glow
            }),
          glowBody,
        )}
      {/if}
      {#if fx}
        {@render section(
          t('Soft edges'),
          !!fx.softEdge,
          (on) =>
            patchFx((el) => {
              if (on) el.softEdge = Math.round(10 * designScale())
              else delete el.softEdge
            }),
          softEdgeBody,
        )}
        {@render section(
          t('Reflection'),
          !!fx.reflection,
          (on) =>
            patchFx((el) => {
              if (on) el.reflection = { size: 0.5, distance: 0, transparency: 0.5 }
              else delete el.reflection
            }),
          reflectionBody,
        )}
      {/if}
      {#if image}
        {@render section(
          t('Border'),
          !!image.borderWidth,
          (on) =>
            patch<ImageElement>('image', (el) => {
              el.borderWidth = on ? Math.max(2, Math.round(6 * designScale())) : undefined
              el.borderColor = on ? (el.borderColor ?? '#ffffff') : el.borderColor
            }),
          borderBody,
        )}
      {/if}
    </div>
  {/snippet}
</Popover>

<style>
  .section {
    padding: 0.75rem;
  }

  .spread {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .section-title {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .section-body {
    margin-top: 0.625rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .row-label {
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .slider-head {
    margin-bottom: 0.25rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .slider-label {
    color: var(--color-ink-500);
  }

  .slider-value {
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }

  .presets {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .preset-group {
    font-size: 11px;
    color: var(--color-ink-400);
  }

  .preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    color: var(--color-ink-700);
  }

  .preset {
    height: 1.5rem;
    width: 1.5rem;
    border-radius: 0.25rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
  }

  @media (hover: hover) {
    .preset:hover {
      border-color: var(--color-brand-400);
    }
  }

  .active {
    border-color: var(--color-brand-300);
    color: var(--color-brand-700);
  }

  .open {
    box-shadow: 0 0 0 2px var(--color-brand-300);
  }

  .sections {
    display: flex;
    flex-direction: column;
  }

  /* divide-y; outranks the reset's border: 0 */
  .sections > :global(:not(:last-child)) {
    border-bottom-style: solid;
    border-top-style: solid;
    border-top-width: 0;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
  }
</style>
