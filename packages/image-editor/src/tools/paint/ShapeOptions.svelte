<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Shapes: Fill and Stroke, each a checkbox and a colour, Width; Rounded rectangle: Radius;
     Polygon: Sides; Star: Points; Line and Arrow: Fill and Width. With a shape layer active the
     fields show its values and change it (docs/spec/image-editor.md, Layer model › Shape layers). -->
<script lang="ts">
  import '../../late/words'
  import ColorDropdown from '@gladoffice/ui/svelte/ColorDropdown.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import { lateText } from '../../late/strings.svelte'
  import { KINDS, type StrokeAlign, type StrokeCap, type StrokeJoin } from '../../shape/model'
  import type { ToolOptionsProps } from '../context'
  import type { ShapeHandler, ShapeState } from '../shapes.svelte'

  let { ctx, handler }: ToolOptionsProps = $props()
  const tool = $derived(handler as ShapeHandler)
  const s = $derived(tool.state)
  /** the active shape layer's source, followed through the history */
  const shape = $derived.by(() => {
    void ctx.version
    return tool.active()
  })
  const g = $derived(shape?.geometry)
  const kind = $derived(g?.kind ?? KINDS[tool.kind])
  const line = $derived(kind === 'line' || kind === 'arrow')
  const fill = $derived(shape ? !!shape.fill : s.fill)
  const fillColor = $derived(shape?.fill ?? s.fillColor ?? ctx.colors.foreground)
  const stroke = $derived(shape ? !!shape.stroke : s.stroke)
  const strokeColor = $derived(shape?.stroke?.color ?? s.strokeColor)
  const width = $derived(
    g?.kind === 'line' || g?.kind === 'arrow' ? g.width : (shape?.stroke?.width ?? s.width),
  )
  const align = $derived(shape ? (shape.stroke?.align ?? 'inside') : s.strokeAlign)
  const uid = $props.id()
  const cap = $derived(shape ? (shape.stroke?.cap ?? 'round') : s.strokeCap)
  const join = $derived(shape ? (shape.stroke?.join ?? 'round') : s.strokeJoin)
  const dash = $derived(shape ? (shape.stroke?.dash ?? null) : s.strokeDash)
  /** the dash presets in stroke widths, Photoshop's dashed line and a dotted one (round caps on zero-length dashes) */
  const DASHES: Record<'solid' | 'dashed' | 'dotted', number[] | null> = {
    solid: null,
    dashed: [4, 2],
    dotted: [0, 2],
  }
  const dashName = $derived(!dash?.length ? 'solid' : dash.join() === '0,2' ? 'dotted' : 'dashed')
  const late = (key: Parameters<typeof lateText>[1]) => lateText(ctx.lang ?? 'en', key)
  const radius = $derived(g?.kind === 'rounded' ? g.radius : s.radius)
  const sides = $derived(g?.kind === 'polygon' ? g.sides : s.sides)
  const points = $derived(g?.kind === 'star' ? g.points : s.points)

  /** a number field's value, clamped and whole */
  function set(key: 'width' | 'radius' | 'sides' | 'points', v: number, min: number, max: number) {
    tool.set({ [key]: Math.min(max, Math.max(min, Math.round(v))) } as Partial<ShapeState>)
  }
  /** a count field's value; nothing while it is not a number */
  function number(key: 'sides' | 'points', input: HTMLInputElement, min: number, max: number) {
    if (Number.isFinite(input.valueAsNumber)) set(key, input.valueAsNumber, min, max)
  }
</script>

{#snippet px(
  key: 'width' | 'radius',
  value: number,
  min: number,
  max: number,
  attrs: Record<string, string>,
)}
  <UnitField
    unit=""
    {min}
    {max}
    {value}
    oninput={(n) => set(key, n, min, max)}
    onCommit={(n) => n !== null && set(key, n, min, max)}
    class="pe-number"
    {attrs}
  />
{/snippet}

<label
  ><input
    type="checkbox"
    checked={fill}
    onchange={(e) => tool.set({ fill: e.currentTarget.checked })}
    data-pe-shape-fill
  />
  {ctx.t('fill')}</label
>
<ColorDropdown
  label={lateText(ctx.lang ?? 'en', 'fillColor')}
  tip={lateText(ctx.lang ?? 'en', 'fillColor')}
  value={fillColor}
  onPick={(hex) => {
    if (hex) tool.set({ fillColor: hex })
  }}
  data-pe-shape-fill-color=""
/>
{#if !line}
  <label
    ><input
      type="checkbox"
      checked={stroke}
      onchange={(e) => tool.set({ stroke: e.currentTarget.checked })}
      data-pe-shape-stroke
    />
    {ctx.t('stroke')}</label
  >
  <ColorDropdown
    label={ctx.t('strokeColor')}
    tip={ctx.t('strokeColor')}
    value={strokeColor}
    onPick={(hex) => {
      if (hex) tool.set({ strokeColor: hex })
    }}
    data-pe-shape-stroke-color=""
  />
{/if}
{#if line || stroke}
  <label
    >{ctx.t('width')}
    {@render px('width', width, 1, 100, { 'data-pe-shape-width': '' })}</label
  >
{/if}
{#if !line && stroke && kind !== 'path'}
  <!-- Photoshop's stroke Align: inside, centred on or outside the edge -->
  <span class="pe-shape-align" data-pe-shape-align>
    <span id="{uid}-align">{ctx.t('strokePosition')}</span>
    <Select
      bind:value={() => align, (v) => tool.set({ strokeAlign: v as StrokeAlign })}
      labelledby="{uid}-align"
      options={[
        { value: 'inside', label: ctx.t('strokeInside') },
        { value: 'center', label: ctx.t('strokeCenter') },
        { value: 'outside', label: ctx.t('strokeOutside') },
      ]}
    />
  </span>
{/if}
{#if !line && stroke}
  <!-- Photoshop's stroke options: Caps, Corners and Dashes -->
  <span class="pe-shape-look" data-pe-shape-caps>
    <span id="{uid}-caps">{late('strokeCaps')}</span>
    <Select
      bind:value={() => cap, (v) => tool.set({ strokeCap: v as StrokeCap })}
      labelledby="{uid}-caps"
      options={[
        { value: 'butt', label: late('capButt') },
        { value: 'round', label: late('capRound') },
        { value: 'square', label: late('capSquare') },
      ]}
    />
  </span>
  <span class="pe-shape-look" data-pe-shape-corners>
    <span id="{uid}-corners">{late('strokeCorners')}</span>
    <Select
      bind:value={() => join, (v) => tool.set({ strokeJoin: v as StrokeJoin })}
      labelledby="{uid}-corners"
      options={[
        { value: 'miter', label: late('joinMiter') },
        { value: 'round', label: late('joinRound') },
        { value: 'bevel', label: late('joinBevel') },
      ]}
    />
  </span>
  <span class="pe-shape-look" data-pe-shape-dashes>
    <span id="{uid}-dashes">{late('strokeDashes')}</span>
    <Select
      bind:value={() => dashName, (v) => tool.set({ strokeDash: DASHES[v as keyof typeof DASHES] })}
      labelledby="{uid}-dashes"
      options={[
        { value: 'solid', label: late('dashSolid') },
        { value: 'dashed', label: late('dashDashed') },
        { value: 'dotted', label: late('dashDotted') },
      ]}
    />
  </span>
{/if}
{#if kind === 'rounded'}
  <label
    >{ctx.t('radius')}
    {@render px('radius', radius, 0, 1000, { 'data-pe-shape-radius': '' })}</label
  >
{:else if kind === 'polygon'}
  <label
    >{ctx.t('sides')}
    <input
      type="number"
      min="3"
      max="12"
      value={sides}
      oninput={(e) => number('sides', e.currentTarget, 3, 12)}
      class="pe-number"
      data-pe-shape-sides
    /></label
  >
{:else if kind === 'star'}
  <label
    >{ctx.t('points')}
    <input
      type="number"
      min="3"
      max="12"
      value={points}
      oninput={(e) => number('points', e.currentTarget, 3, 12)}
      class="pe-number"
      data-pe-shape-points
    /></label
  >
{/if}
