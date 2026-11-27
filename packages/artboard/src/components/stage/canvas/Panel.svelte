<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../../i18n'
  import { editor } from '../../../store/editorStore.svelte'
  import type { CanvasElement } from '../../../types'
  import { stageStops, type StageTarget } from '../../../stage/edit'
  import { stageTrack } from '../../../stage/track'
  import {
    addCanvasDecoration,
    canvasOf,
    removeCanvasDecoration,
    setCanvasDecoration,
  } from '../../../stage/canvas/edit'
  import { createImage, createShape, createText } from '../../../utils/factory'
  import { pickedPlace } from './map'
  import { onPlane } from './place'
  import { canvasMap } from './state.svelte'
  import Map from './Map.svelte'

  /**
   * The canvas's side panel in Stage mode (docs/spec/slides-stage.md, 10.8): add a decoration
   * (a shape, a text, a picture, or the slide's selected elements moved onto the plane), the
   * selected decoration's lift and text, and Slight depth. The overview map covers the canvas.
   */
  let { target, stop }: { target: StageTarget; stop: string | undefined } = $props()

  const canvas = $derived(canvasOf(editor.doc, target))
  const deck = $derived(target.page === undefined)
  const picked = $derived.by(() => {
    const pick = canvasMap.pick
    return pick && 'decoration' in pick
      ? canvas?.decorations?.find((d) => d.element.id === pick.decoration)
      : undefined
  })
  /** the slide's selected elements, which can move onto the plane (a deck's) */
  const selected = $derived(
    deck ? editor.page.elements.filter((e) => editor.selection.includes(e.id)) : [],
  )

  /** the current board's centre on the plane, units */
  function here() {
    if (!canvas || !stop) return { x: 0, y: 0 }
    const track = stageTrack(canvas, stageStops(editor.doc, target), editor.doc)
    return pickedPlace(canvas, track, { board: stop }) ?? { x: 0, y: 0 }
  }

  /** a new decoration, centred on the current board */
  function add(element: CanvasElement) {
    const c = here()
    const el = {
      ...element,
      x: c.x - element.width / 2,
      y: c.y - element.height / 2,
    } as CanvasElement
    editor.mapDocument((d) => {
      const s = canvasOf(d, target)
      if (s) addCanvasDecoration(s, { element: el })
    })
    canvasMap.pick = { decoration: el.id }
  }

  const addShape = () => add(createShape({ width: 320, height: 320 }))
  const addText = () =>
    add(createText({ width: 640, height: 120, fontSize: 72, text: t('Text|canvas decoration') }))

  let file = $state<HTMLInputElement>()
  function addPicture(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const chosen = input.files?.[0]
    input.value = ''
    if (!chosen) return
    const reader = new FileReader()
    reader.onload = () => {
      const src = String(reader.result)
      const img = new Image()
      img.onload = () => {
        const k = 640 / Math.max(img.naturalWidth, img.naturalHeight, 1)
        add(createImage({ src, width: img.naturalWidth * k, height: img.naturalHeight * k }))
      }
      img.src = src
    }
    reader.readAsDataURL(chosen)
  }

  /** the slide's selected elements onto the plane, where they stand on its board */
  function moveToPlane() {
    if (!canvas || !stop || !selected.length) return
    const track = stageTrack(canvas, stageStops(editor.doc, target), editor.doc)
    const board = pickedPlace(canvas, track, { board: stop })
    if (!board) return
    const ids = new Set(selected.map((e) => e.id))
    const moved = selected.map((el) => onPlane(el, board, editor.doc))
    editor.mapDocument((d) => {
      const s = canvasOf(d, target)
      const page = d.pages.find((p) => p.id === editor.page.id)
      if (!s || !page) return
      page.elements = page.elements.filter((e) => !ids.has(e.id))
      for (const el of moved) addCanvasDecoration(s, { element: el })
    })
    editor.selection = []
  }

  function setLift(lift: number) {
    const id = picked?.element.id
    if (!id) return
    editor.mapDocument((d) => {
      const s = canvasOf(d, target)
      if (s) setCanvasDecoration(s, id, { lift: lift > 0 ? lift : null })
    })
  }

  function setText(text: string) {
    const id = picked?.element.id
    if (!id) return
    editor.mapDocument((d) => {
      const el = canvasOf(d, target)?.decorations?.find((x) => x.element.id === id)?.element
      if (el?.type !== 'text') return
      el.text = text
      delete el.paragraphs
    })
  }

  function remove() {
    const id = picked?.element.id
    if (!id) return
    editor.mapDocument((d) => {
      const s = canvasOf(d, target)
      if (s) removeCanvasDecoration(s, id)
    })
    canvasMap.pick = null
  }

  function setDepth(on: boolean) {
    editor.mapDocument((d) => {
      const stage = canvasOf(d, target)
      if (!stage) return
      if (on) stage.depth = {}
      else delete stage.depth
    })
  }
</script>

<Map {target} />

<div
  class="stage-panel canvas-panel"
  data-stage-panel="canvas"
  data-stop={stop}
  data-page={target.page}
>
  <div class="section">{t('Decorations|canvas stage')}</div>
  <div class="adds">
    <button type="button" class="artboard-btn-ghost" data-canvas-add="shape" onclick={addShape}
      >{t('Shape|canvas decoration')}</button
    >
    <button type="button" class="artboard-btn-ghost" data-canvas-add="text" onclick={addText}
      >{t('Text|canvas decoration')}</button
    >
    <button
      type="button"
      class="artboard-btn-ghost"
      data-canvas-add="picture"
      onclick={() => file?.click()}
    >
      {t('Picture…|canvas decoration')}
    </button>
    <input bind:this={file} type="file" accept="image/*" hidden onchange={addPicture} />
  </div>
  {#if selected.length}
    <button
      type="button"
      class="artboard-btn-ghost"
      data-canvas-add="selection"
      onclick={moveToPlane}
    >
      {t('Move the selected elements onto the plane|canvas stage')}
    </button>
  {/if}
  {#if picked}
    <label class="field">
      <span class="section">{t('Lift|canvas decoration')}</span>
      <input
        class="artboard-range"
        type="range"
        min="0"
        max="1000"
        step="10"
        value={picked.lift ?? 0}
        onchange={(e) => setLift(Number(e.currentTarget.value))}
      />
    </label>
    {#if picked.element.type === 'text'}
      <label class="field">
        <span class="section">{t('Text|canvas decoration')}</span>
        <textarea
          class="text"
          rows="3"
          value={picked.element.text}
          onchange={(e) => setText(e.currentTarget.value)}></textarea>
      </label>
    {/if}
    <button type="button" class="artboard-btn-ghost" data-canvas-remove onclick={remove}
      >{t('Remove|canvas decoration')}</button
    >
  {/if}
  <label class="row">
    <input
      type="checkbox"
      checked={!!canvas?.depth}
      onchange={(e) => setDepth(e.currentTarget.checked)}
    />
    {t('Slight depth|canvas stage')}
  </label>
  <p class="hint">
    {t(
      'Drag boards and decorations on the map; the corner handle scales, the round one turns.|canvas stage',
    )}
  </p>
</div>

<style>
  .canvas-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-inline: 0.75rem;
    padding-bottom: 1rem;
  }
  .section {
    margin-top: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }
  .adds {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .text {
    border: 1px solid var(--color-ink-200);
    border-radius: 0.375rem;
    padding: 0.25rem 0.5rem;
    background: var(--color-surface);
    color: var(--color-ink-700);
    font: inherit;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    cursor: pointer;
  }
  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--color-ink-500);
  }
</style>
