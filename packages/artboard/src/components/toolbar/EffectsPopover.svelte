<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { Sparkles } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { ImageElement, Shadow, ShapeElement, TextElement } from '../../types'
  import { t } from '../../i18n'
  import { designScale } from '../actions'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import GestureSlider from '../ui/GestureSlider.svelte'
  import Icon from '../ui/Icon.svelte'
  import Popover from '../ui/Popover.svelte'
  import Switch from '../ui/Switch.svelte'
  import { SHADOW_PRESETS, presetShadow, shadowOffset, shadowPolar } from '../../utils/shadow'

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
  const active = $derived(
    !!(
      shadow ||
      text?.strokeWidth ||
      text?.backgroundColor ||
      image?.borderWidth ||
      fx?.glow ||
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
  <div class="p-3">
    <div class="flex items-center justify-between">
      <span class="text-xs font-semibold text-ink-800">{title}</span>
      <Switch {on} onChange={onToggle} label={title} />
    </div>
    {#if on && body}<div class="mt-2.5 flex flex-col gap-2">{@render body()}</div>{/if}
  </div>
{/snippet}

{#snippet colorRow(label: string, value: string, onChange: (c: string) => void)}
  <div class="flex items-center justify-between">
    <span class="text-xs text-ink-500">{label}</span>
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
    <div class="mb-1 flex items-center justify-between text-xs">
      <span class="text-ink-500">{label}</span>
      <span class="tabular-nums text-ink-400">{Math.round(value * 10) / 10}</span>
    </div>
    <GestureSlider {value} {min} {max} {step} {onChange} {label} />
  </div>
{/snippet}

{#snippet shadowBody()}
  {#if shadow}
    <div class="flex flex-col gap-1.5" data-shadow-presets>
      {#each GALLERY as group (group.label)}
        <span class="text-[11px] text-ink-400">{t(group.label)}</span>
        <div class="flex flex-wrap gap-1.5 text-ink-700">
          {#each group.keys as key, i (key)}
            <button
              type="button"
              data-shadow-preset={key}
              title="{t(group.label)} {i + 1}"
              aria-label="{t(group.label)} {i + 1}"
              class="h-6 w-6 rounded-sm border border-ink-200 bg-surface hover:border-brand-400"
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
  {#if fx?.glow}
    {@render colorRow(t('Color'), fx.glow.color, (color) =>
      patchFx((el) => (el.glow = { ...el.glow!, color }), true),
    )}
    {@render sliderRow(t('Size'), fx.glow.size, 1, 80, (size) =>
      patchFx((el) => (el.glow = { ...el.glow!, size }), true),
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
      title={t('Effects: shadow, outline, highlight')}
      class="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors hover:bg-ink-50 {active
        ? 'border-brand-300 text-brand-700'
        : 'border-ink-200 text-ink-700'} {open ? 'ring-2 ring-brand-300' : ''}"
    >
      <Icon icon={Sparkles} size={14} />
      {t('Effects')}
    </button>
  {/snippet}
  {#snippet children()}
    <div class="flex flex-col divide-y divide-ink-100">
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
      {#if fx}
        {@render section(
          t('Glow'),
          !!fx.glow,
          (on) =>
            patchFx((el) => {
              if (on) el.glow = { color: '#4472c499', size: Math.round(10 * designScale()) }
              else delete el.glow
            }),
          glowBody,
        )}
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
