<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The Brush settings panel of Brush, Eraser and Smudge (docs/spec/image-editor.md, Brush
     options UI › Brush settings): not modal, at the canvas area's top end corner (a bottom
     sheet on a phone), a live preview and the sections of the brush's field table. Batch 2
     adds the preset head (name, Modified, Reset, Save as my brush…) above the preview and
     its sections to SECTIONS; their rows come from the table. -->
<script lang="ts">
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import type { EditorState } from '../editor/state.svelte'
  import { lateText, type LateKey } from '../late/strings.svelte'
  import AngleDial from './AngleDial.svelte'
  import { isModified, presetName, resetPreset, saveMyBrush } from './choice'
  import {
    BRUSH_FIELDS,
    SECTIONS,
    bitmapTip,
    setValueAt,
    valueAt,
    type BrushField,
    type BrushTool,
    type Section,
  } from './fields'
  import { pressureCurve, type PressureShape } from './curve'
  import { isPaperId, isTipId, type PaperId } from './ids'
  import { loadBrushMedia } from './media'
  import { drawPreview, drawTip, mapsFor } from './preview'

  let { ed, id, onclose }: { ed: EditorState; id: string; onclose: () => void } = $props()
  const uid = $props.id()
  const t = (key: LateKey) => lateText(ed.code, key)
  const tool = $derived(ed.tool as BrushTool)
  const rows = (section: Section) =>
    BRUSH_FIELDS.filter((f) => f.section === section && f.tools.includes(tool))
  const SECTION_LABELS: Record<Section, LateKey> = {
    tip: 'sectionTip',
    shape: 'sectionShape',
    dynamics: 'sectionDynamics',
    texture: 'sectionTexture',
    ink: 'sectionInk',
    wet: 'sectionWet',
  }
  const TILE_LABELS: Record<string, LateKey> = {
    round: 'tipRound',
    flat: 'tipFlat',
    bristle: 'tipBristle',
    'bristle-round': 'tipBristleRound',
    'bristle-split': 'tipBristleSplit',
    'bristle-flat': 'tipBristleFlat',
    knife: 'tipKnife',
    chalk: 'tipChalk',
    charcoal: 'tipCharcoal',
    pencil: 'tipPencil',
    splash: 'tipSplash',
    wash: 'tipWash',
    smooth: 'paperSmooth',
    xuan: 'paperXuan',
    watercolour: 'paperWatercolour',
    pastel: 'paperPastel',
    canvas: 'paperCanvas',
  }
  const SHAPE_LABELS: Record<string, LateKey> = {
    off: 'curveOff',
    linear: 'curveLinear',
    soft: 'curveSoft',
    firm: 'curveFirm',
  }
  /** a field's test hook: `data-pe-` and its name in kebab case (data-pe-taper-start) */
  const attr = (f: BrushField) =>
    `data-pe-${f.path
      .split('.')
      .pop()!
      .replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`
  // the paper is the picture's, every other field the brush's
  const get = (f: BrushField) => (f.path === 'texture.paper' ? ed.paper : valueAt(ed.brush, f.path))
  const set = (f: BrushField, value: unknown) => {
    if (f.path === 'texture.paper') {
      if (isPaperId(value)) ed.setPaper(value)
    } else setValueAt(ed.brush, f.path, value)
  }
  const bitmap = $derived(bitmapTip(ed.brush) !== null)
  const disabled = (f: BrushField) => f.path === 'hardness' && bitmap

  // an AI op may have set the picture's paper since the controls last showed it
  $effect(() => {
    ed.paper = ed.doc.paper
  })
  // a stroke starts synchronously: the brush's tip and the paper load as soon as they are named
  $effect(() => {
    const tip = bitmapTip(ed.brush)
    if (tip) void loadBrushMedia(tip).catch(() => {})
    if (ed.brush.texture.grain > 0) void loadBrushMedia(ed.paper).catch(() => {})
  })

  const name = $derived(presetName(ed.code, ed.brushPresets[tool]))
  const modified = $derived(isModified(ed))
  let naming = $state(false)
  let newName = $state('')
  let full = $state(false)
  function save() {
    if (!newName.trim()) return
    full = !saveMyBrush(ed, newName)
    naming = full
    if (!full) newName = ''
  }

  let preview = $state<HTMLCanvasElement>()
  // drawn again on the next frame after a change
  $effect(() => {
    const values = $state.snapshot(ed.brush)
    const color = ed.ctx.rgb('foreground')
    const eraser = ed.tool === 'eraser'
    const paper = ed.paper
    const canvas = preview
    if (!canvas) return
    let stop = false
    const frame = requestAnimationFrame(async () => {
      const maps = await mapsFor(values, paper)
      if (!stop) drawPreview(canvas, values, color, eraser, maps)
    })
    return () => {
      stop = true
      cancelAnimationFrame(frame)
    }
  })

  /** a tile: a tip's dab or a paper's grain, drawn by the engine */
  function tile(canvas: HTMLCanvasElement, value: string) {
    const values = $state.snapshot(ed.brush)
    if (isTipId(value))
      void loadBrushMedia(value)
        .catch(() => null)
        .then((maps) => drawTip(canvas, values, value, maps))
    else if (isPaperId(value))
      void mapsFor({ ...values, size: 30, texture: { grain: 100 } }, value as PaperId).then(
        (maps) =>
          drawPreview(
            canvas,
            { ...values, size: 30, texture: { grain: 100 } },
            [0, 0, 0],
            false,
            maps,
          ),
      )
    else drawTip(canvas, values, value, null)
  }

  /** a pressure shape's button: its curve from the smallest share to full */
  function curve(canvas: HTMLCanvasElement, shape: string) {
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const { width: w, height: h } = canvas
    ctx.clearRect(0, 0, w, h)
    ctx.strokeStyle = getComputedStyle(canvas).color
    ctx.lineWidth = 1.5
    ctx.beginPath()
    for (let k = 0; k <= 16; k++) {
      const p = k / 16
      const v = pressureCurve(shape as PressureShape, 0, p)
      const x = 3 + p * (w - 6)
      const y = h - 3 - v * (h - 6)
      if (k) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
    }
    ctx.stroke()
  }

  function tilesKey(e: KeyboardEvent, f: BrushField & { type: 'enum' }) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const values = f.values
    const at = values.indexOf(get(f) as string)
    const next = values[(at + step + values.length) % values.length]!
    set(f, next)
    ;(e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-value="${next}"]`)?.focus()
  }
</script>

<div
  {id}
  class="pe-brush-settings"
  role="dialog"
  aria-modal="false"
  aria-label={ed.t('brushSettings')}
  data-pe-brush-panel
  tabindex="-1"
  onkeydown={(e) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    onclose()
  }}
>
  <div class="pe-brush-head">
    <span class="pe-brush-title">{ed.t('brushSettings')}</span>
    <button
      type="button"
      class="pe-icon-button"
      aria-label={ed.t('close')}
      title={ed.t('close')}
      onclick={onclose}
      data-pe-brush-close>×</button
    >
  </div>
  <div class="pe-brush-preset-head">
    <button
      type="button"
      class="pe-text-button pe-brush-preset-name"
      onclick={() => (ed.presetPickerOpen = true)}
      data-pe-brush-preset-name>{name}</button
    >
    {#if modified}<span class="pe-brush-modified" data-pe-brush-modified>{t('presetModified')}</span
      >{/if}
    <button
      type="button"
      class="pe-text-button"
      disabled={!modified}
      onclick={() => resetPreset(ed)}
      data-pe-brush-reset>{t('presetReset')}</button
    >
    <button
      type="button"
      class="pe-text-button"
      aria-expanded={naming}
      onclick={() => {
        naming = !naming
        full = false
      }}
      data-pe-brush-save>{t('saveMyBrush')}</button
    >
  </div>
  {#if naming}
    <!-- svelte-ignore a11y_autofocus -->
    <input
      class="pe-brush-name-field"
      aria-label={t('myBrushName')}
      placeholder={t('myBrushName')}
      maxlength="64"
      autofocus
      bind:value={newName}
      onkeydown={(e) => {
        if (e.key === 'Enter') save()
        else if (e.key === 'Escape') {
          e.stopPropagation()
          naming = false
        }
      }}
      data-pe-brush-name
    />
    {#if full}<p class="pe-brush-note" role="alert">{t('myBrushesFull')}</p>{/if}
  {/if}
  <div class="pe-brush-preview" role="img" aria-label={t('strokePreview')} data-pe-brush-preview>
    <canvas width="288" height="72" bind:this={preview}></canvas>
  </div>
  {#each SECTIONS as section (section)}
    {@const fields = rows(section)}
    {#if fields.length}
      {@const open = ed.brushSettings.sections[section] ?? false}
      <section class="pe-brush-section" data-pe-brush-section={section}>
        <h3>
          <button
            type="button"
            class="pe-brush-disclosure"
            aria-expanded={open}
            aria-controls="{uid}-{section}"
            onclick={() => (ed.brushSettings.sections[section] = !open)}
            >{t(SECTION_LABELS[section])}</button
          >
        </h3>
        <div id="{uid}-{section}" class="pe-brush-rows" hidden={!open}>
          {#each fields as f (f.path)}
            {#if f.section !== 'bar'}
              {@const label = t(f.label)}
              {#if f.control === 'tiles' && f.type === 'enum'}
                <div
                  class="pe-tip-tiles"
                  role="radiogroup"
                  aria-label={label}
                  tabindex="-1"
                  onkeydown={(e) => tilesKey(e, f)}
                  {...{ [f.path === 'texture.paper' ? 'data-pe-paper' : 'data-pe-tip']: '' }}
                >
                  {#each f.values as value (value)}
                    {@const on = get(f) === value}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={on}
                      tabindex={on ? 0 : -1}
                      aria-label={t(TILE_LABELS[value]!)}
                      title={t(TILE_LABELS[value]!)}
                      class="pe-tip-tile"
                      data-value={value}
                      onclick={() => set(f, value)}
                      ><canvas width="56" height="40" use:tile={value}></canvas></button
                    >
                  {/each}
                </div>
              {:else if f.control === 'shapes' && f.type === 'enum'}
                <div class="pe-brush-row">
                  <span>{label}</span>
                  <div
                    class="pe-curve-shapes"
                    role="radiogroup"
                    aria-label={label}
                    tabindex="-1"
                    onkeydown={(e) => tilesKey(e, f)}
                    {...{ [attr(f)]: '' }}
                  >
                    {#each f.values as value (value)}
                      {@const on = get(f) === value}
                      <button
                        type="button"
                        role="radio"
                        aria-checked={on}
                        tabindex={on ? 0 : -1}
                        aria-label={t(SHAPE_LABELS[value]!)}
                        title={t(SHAPE_LABELS[value]!)}
                        class="pe-curve-shape"
                        data-value={value}
                        onclick={() => set(f, value)}
                        ><canvas width="24" height="24" use:curve={value}></canvas></button
                      >
                    {/each}
                  </div>
                </div>
                {#if f.path === 'dynamics.flowCurve' || (f.path === 'dynamics.sizeCurve' && tool === 'smudge')}
                  <label class="pe-brush-row"
                    ><input
                      type="checkbox"
                      checked={ed.pressureFromSpeed}
                      onchange={(e) => ed.setPressureFromSpeed(e.currentTarget.checked)}
                      data-pe-pressure-from-speed
                    />
                    {t('pressureFromSpeed')}</label
                  >
                  {#if !ed.penUsed && !ed.pressureFromSpeed}<p class="pe-brush-note">
                      {t('pressureNeedsPen')}
                    </p>{/if}
                {/if}
              {:else if f.control === 'slider' && f.type === 'number'}
                <SliderField
                  {label}
                  disabled={disabled(f)}
                  min={f.min}
                  max={f.max}
                  unit={f.unit}
                  bind:value={() => get(f) as number, (v) => set(f, v)}
                  fieldClass="pe-number"
                  fieldAttrs={{
                    [attr(f)]: '',
                    ...(disabled(f) ? { title: t('hardnessBitmapTip') } : {}),
                  }}
                />
              {:else if (f.control === 'dial' || f.control === 'number') && f.type === 'number'}
                <label class="pe-brush-row">
                  <span>{label}</span>
                  <UnitField
                    value={get(f) as number}
                    unit={f.unit}
                    min={f.min}
                    max={f.max}
                    {label}
                    oninput={(v) => set(f, v)}
                    onCommit={(v) => v !== null && set(f, v)}
                    class="pe-number"
                    attrs={{ [attr(f)]: '' }}
                  />
                  {#if f.control === 'dial'}
                    <AngleDial
                      bind:angle={() => get(f) as number, (v) => set(f, v)}
                      roundness={ed.brush.tip.roundness}
                      follows={ed.brush.tip.angleFollowsStroke}
                      {label}
                    />
                  {/if}
                </label>
              {:else if f.control === 'checkbox'}
                <label class="pe-brush-row"
                  ><input
                    type="checkbox"
                    checked={get(f) as boolean}
                    onchange={(e) => set(f, e.currentTarget.checked)}
                    {...{ [attr(f)]: '' }}
                  />
                  {label}</label
                >
              {/if}
            {/if}
          {/each}
        </div>
      </section>
    {/if}
  {/each}
</div>

<style>
  .pe-brush-settings {
    position: absolute;
    top: 8px;
    inset-inline-end: 8px;
    z-index: 5;
    width: 320px;
    max-height: calc(100% - 16px);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px 12px 12px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow: var(--shadow-menu);
  }
  .pe-brush-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .pe-brush-title {
    font-weight: 600;
  }
  .pe-brush-head button {
    cursor: pointer;
    width: 28px;
    height: 28px;
  }
  /* sticky while the sections scroll */
  .pe-brush-preview {
    position: sticky;
    top: -8px;
    z-index: 1;
    width: 288px;
    height: 72px;
    align-self: center;
    border: 1px solid var(--border-subtle);
  }
  .pe-brush-preview canvas {
    display: block;
  }
  .pe-brush-section h3 {
    margin: 0;
    font-size: inherit;
  }
  .pe-brush-disclosure {
    width: 100%;
    min-height: 28px;
    text-align: start;
    font-weight: 600;
    cursor: pointer;
    background: none;
    border: 0;
    color: inherit;
  }
  .pe-brush-disclosure::before {
    content: '▸ ';
  }
  .pe-brush-disclosure[aria-expanded='true']::before {
    content: '▾ ';
  }
  .pe-brush-rows {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 4px 0;
  }
  .pe-brush-rows[hidden] {
    display: none;
  }
  .pe-brush-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    cursor: pointer;
  }
  .pe-tip-tiles {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .pe-brush-preset-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
  .pe-brush-preset-name {
    font-weight: 600;
  }
  .pe-brush-modified,
  .pe-brush-note {
    margin: 0;
    color: var(--text-muted);
  }
  .pe-brush-name-field {
    min-height: 28px;
  }
  .pe-curve-shapes {
    display: flex;
    gap: 4px;
    margin-inline-start: auto;
  }
  .pe-curve-shape {
    width: 28px;
    height: 28px;
    padding: 1px;
    cursor: pointer;
    color: inherit;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .pe-curve-shape[aria-checked='true'] {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .pe-curve-shape canvas {
    display: block;
  }
  .pe-tip-tile {
    padding: 0;
    width: 56px;
    height: 40px;
    cursor: pointer;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .pe-tip-tile[aria-checked='true'] {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .pe-tip-tile canvas {
    display: block;
  }
  /* a phone: a bottom sheet over the canvas, the canvas usable above it */
  @media (max-width: 639px) {
    .pe-brush-settings {
      top: auto;
      bottom: 0;
      inset-inline: 0;
      width: auto;
      max-height: 70%;
      border-radius: var(--radius-md) var(--radius-md) 0 0;
    }
  }
  @media (pointer: coarse) {
    .pe-brush-head button,
    .pe-brush-disclosure,
    .pe-brush-row {
      min-height: 44px;
    }
    .pe-tip-tile {
      width: 64px;
      height: 48px;
    }
  }
</style>
