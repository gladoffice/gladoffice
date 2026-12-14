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
  import {
    BRUSH_FIELDS,
    SECTIONS,
    setValueAt,
    valueAt,
    type BrushField,
    type BrushTool,
    type Section,
  } from './fields'
  import { drawPreview, drawTip } from './preview'

  let { ed, id, onclose }: { ed: EditorState; id: string; onclose: () => void } = $props()
  const uid = $props.id()
  const t = (key: LateKey) => lateText(ed.code, key)
  const tool = $derived(ed.tool as BrushTool)
  const rows = (section: Section) =>
    BRUSH_FIELDS.filter((f) => f.section === section && f.tools.includes(tool))
  const SECTION_LABELS: Record<Section, LateKey> = { tip: 'sectionTip', shape: 'sectionShape' }
  const TIP_LABELS: Record<string, LateKey> = {
    round: 'tipRound',
    flat: 'tipFlat',
    bristle: 'tipBristle',
  }
  /** a field's test hook: `data-pe-` and its name in kebab case (data-pe-taper-start) */
  const attr = (f: BrushField) =>
    `data-pe-${f.path.split('.').pop()!.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`
  const get = (f: BrushField) => valueAt(ed.brush, f.path)
  const set = (f: BrushField, value: unknown) => setValueAt(ed.brush, f.path, value)

  let preview = $state<HTMLCanvasElement>()
  // drawn again on the next frame after a change
  $effect(() => {
    const values = $state.snapshot(ed.brush)
    const color = ed.ctx.rgb('foreground')
    const eraser = ed.tool === 'eraser'
    const canvas = preview
    if (!canvas) return
    const frame = requestAnimationFrame(() => drawPreview(canvas, values, color, eraser))
    return () => cancelAnimationFrame(frame)
  })

  /** a Tip tile's dab, drawn by the engine */
  function tile(canvas: HTMLCanvasElement, shape: string) {
    drawTip(canvas, $state.snapshot(ed.brush), shape)
  }

  function tilesKey(e: KeyboardEvent, f: BrushField & { type: 'enum' }) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const values = f.values
    const at = values.indexOf(get(f) as string)
    const next = values[(at + step + values.length) % values.length]!
    set(f, next)
    ;(e.currentTarget as HTMLElement)
      .querySelector<HTMLElement>(`[data-value="${next}"]`)
      ?.focus()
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
                  data-pe-tip
                >
                  {#each f.values as value (value)}
                    {@const on = get(f) === value}
                    <button
                      type="button"
                      role="radio"
                      aria-checked={on}
                      tabindex={on ? 0 : -1}
                      aria-label={t(TIP_LABELS[value]!)}
                      title={t(TIP_LABELS[value]!)}
                      class="pe-tip-tile"
                      data-value={value}
                      onclick={() => set(f, value)}
                      ><canvas width="56" height="40" use:tile={value}></canvas></button
                    >
                  {/each}
                </div>
              {:else if f.control === 'slider' && f.type === 'number'}
                <SliderField
                  {label}
                  min={f.min}
                  max={f.max}
                  unit={f.unit}
                  bind:value={() => get(f) as number, (v) => set(f, v)}
                  fieldClass="pe-number"
                  fieldAttrs={{ [attr(f)]: '' }}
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
    gap: 6px;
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
