<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { t } from '../../../i18n'
  import { editor } from '../../../store/editorStore.svelte'
  import type { CanvasElement } from '../../../types'
  import type { BoardShape, CanvasBoard } from '../../../types-fly-through'
  import { flyThroughStops, type FlyThroughTarget } from '../../../fly-through/edit'
  import { canvasOf } from '../../../fly-through/slides'
  import { flyThroughTrack } from '../../../fly-through/track'
  import { arrangeBoards } from '../../../fly-through/canvas/arrange'
  import { canvasBoards } from '../../../fly-through/canvas/camera'
  import {
    addCanvasDecoration,
    editableCanvas,
    removeCanvasDecoration,
    setCanvasBoard,
    setCanvasDecoration,
  } from '../../../fly-through/canvas/edit'
  import { createImage, createShape, createText } from '../../../utils/factory'
  import { ALIGN_BUTTONS } from '../../toolbar/align-buttons'
  import IconBtn from '../../ui/IconBtn.svelte'
  import { pickedPlace } from './map'
  import { onPlane } from './place'
  import { canvasMap } from './state.svelte'
  import Map from './Map.svelte'
  import Select from '@gladoffice/ui/svelte/Select.svelte'

  /**
   * The canvas's side panel in Fly-through mode (docs/spec/fly-through.md, 10.8): add a decoration
   * (a shape, a text, a picture, or the slide's selected elements moved onto the plane), the
   * selected decoration's lift and text, and Slight depth. The overview map covers the canvas.
   */
  let { target, stop }: { target: FlyThroughTarget; stop: string | undefined } = $props()
  const uid = $props.id()

  const canvas = $derived(canvasOf(editableCanvas(editor.doc, target)))
  const track = $derived(
    canvas && flyThroughTrack(canvas, flyThroughStops(editor.doc, target), editor.doc),
  )
  const deck = $derived(target.page === undefined)
  const boardId = $derived(
    canvasMap.pick && 'board' in canvasMap.pick ? canvasMap.pick.board : stop,
  )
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
    if (!canvas || !track || !stop) return { x: 0, y: 0 }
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
      const s = editableCanvas(d, target)
      if (s) addCanvasDecoration(s, { element: el })
    })
    canvasMap.pick = { decoration: el.id }
    canvasMap.boards = []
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
    if (!canvas || !track || !stop || !selected.length) return
    const board = pickedPlace(canvas, track, { board: stop })
    if (!board) return
    const ids = new Set(selected.map((e) => e.id))
    const moved = selected.map((el) => onPlane(el, board, editor.doc))
    editor.mapDocument((d) => {
      const s = editableCanvas(d, target)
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
      const s = editableCanvas(d, target)
      if (s) setCanvasDecoration(s, id, { lift: lift > 0 ? lift : null })
    })
  }

  function setText(text: string) {
    const id = picked?.element.id
    if (!id) return
    editor.mapDocument((d) => {
      const el = editableCanvas(d, target)?.decorations?.find((x) => x.element.id === id)?.element
      if (el?.type !== 'text') return
      el.text = text
      delete el.paragraphs
    })
  }

  function remove() {
    const id = picked?.element.id
    if (!id) return
    editor.mapDocument((d) => {
      const s = editableCanvas(d, target)
      if (s) removeCanvasDecoration(s, id)
    })
    canvasMap.pick = null
  }

  function setDepth(on: boolean) {
    editor.mapDocument((d) => {
      const flyThrough = editableCanvas(d, target)
      if (!flyThrough) return
      if (on) flyThrough.depth = {}
      else delete flyThrough.depth
    })
  }

  function arrange(
    mode: Parameters<typeof arrangeBoards>[3],
    opts: Parameters<typeof arrangeBoards>[4],
  ) {
    if (!track) return
    editor.mapDocument((d) => {
      const s = editableCanvas(d, target)
      if (s) arrangeBoards(s, track, canvasMap.boards, mode, opts)
    })
  }

  function setShape(id: string, shape: BoardShape) {
    if (!track) return
    editor.mapDocument((d) => {
      const s = editableCanvas(d, target)
      if (!s) return
      const index = track.stops.findIndex((stop) => stop.id === id)
      const place = s.boards?.[id] ?? canvasBoards(s, track)[index]
      if (!place) return
      const board: CanvasBoard = { ...place }
      if (shape === 'rounded') delete board.shape
      else board.shape = shape
      setCanvasBoard(s, id, board)
    })
  }
</script>

<Map {target} />

<div
  class="fly-through-panel canvas-panel"
  data-fly-through-panel="canvas"
  data-stop={stop}
  data-page={target.page}
>
  {#if boardId && canvas}
    {@const id = boardId}
    <div class="row shape">
      <span id="{uid}-shape">{t('Shape|fly-through board')}</span>
      <Select
        labelledby="{uid}-shape"
        data-board-shape=""
        value={canvas.boards?.[id]?.shape ?? 'rounded'}
        options={[
          { value: 'rounded', label: t('Rounded|board shape') },
          { value: 'rect', label: t('Rectangle|board shape') },
          { value: 'circle', label: t('Circle|board shape') },
          { value: 'none', label: t('None|board shape') },
        ]}
        onchange={(e) => setShape(id, e.currentTarget.value)}
      />
    </div>
  {/if}
  {#if canvasMap.boards.length >= 2}
    <section class="arrange">
      <div class="section">{t('Align')}</div>
      <div class="adds">
        {#each ALIGN_BUTTONS as b (b.op)}
          <IconBtn label={t(b.label)} onclick={() => arrange('align', { align: b.op })}>
            <Icon icon={b.icon} size={15} />
          </IconBtn>
        {/each}
      </div>
      {#if canvasMap.boards.length >= 3}
        <div class="adds">
          <button
            type="button"
            class="artboard-btn-ghost distribute"
            title={t('Distribute horizontally')}
            onclick={() => arrange('distribute', { axis: 'h' })}
          >
            <Icon icon={AlignHorizontalDistributeCenter} size={13} />
            {t('Distribute H')}
          </button>
          <button
            type="button"
            class="artboard-btn-ghost distribute"
            title={t('Distribute vertically')}
            onclick={() => arrange('distribute', { axis: 'v' })}
          >
            <Icon icon={AlignVerticalDistributeCenter} size={13} />
            {t('Distribute V')}
          </button>
        </div>
      {/if}
      <button type="button" class="artboard-btn-ghost" onclick={() => arrange('circle', {})}>
        {t('Arrange in a circle|canvas boards')}
      </button>
    </section>
  {/if}
  <div class="section">{t('Decorations|canvas fly-through')}</div>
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
      {t('Move the selected elements onto the plane|canvas fly-through')}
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
    {t('Slight depth|canvas fly-through')}
  </label>
  <p class="hint">
    {t(
      'Drag boards and decorations on the map; the corner handle scales, the round one turns.|canvas fly-through',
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
  .arrange {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.375rem;
  }
  .distribute {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }
  .shape {
    justify-content: space-between;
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
