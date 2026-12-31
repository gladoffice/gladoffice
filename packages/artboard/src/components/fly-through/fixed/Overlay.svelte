<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../../i18n'
  import { editor } from '../../../store/editorStore.svelte'
  import type { CanvasElement } from '../../../types'
  import { fixedBox, fixedPlace } from '../../../fly-through/fixed/paint'
  import { startDrag } from '../../../utils/drag'
  import { angleFrom, normalizeDeg, rectCenter, resizeRotatedRect } from '../../../utils/geometry'
  import { handlesFor, handleStyle, keepAspectFor, settledTurn } from '../../canvas/handles'
  import type { HandleId } from '../../canvas/textResize'
  import { pageFrame } from '../page-frame.svelte'
  import { flyThroughView } from '../state.svelte'

  /**
   * The scene's objects at the current stop over the canvas in Fly-through mode
   * (docs/spec/fly-through.md, 13.8): a box per object picks and moves it, the picked one's
   * handles resize and turn it. A drag changes the object as it goes and is one undo step.
   */
  type Change = Partial<Pick<CanvasElement, 'x' | 'y' | 'width' | 'height' | 'rotation'>>
  let {
    objects,
    picked,
    onPick,
    onChange,
    onRemove,
  }: {
    /** drawn in this order, at their states here */
    objects: { label: string; element: CanvasElement }[]
    picked: string | null
    onPick: (id: string) => void
    /** new numbers for the picked object at this stop */
    onChange: (change: Change) => void
    onRemove: () => void
  } = $props()

  const place = pageFrame()
  /** the scene's frame on the screen: the document's size at the top of the page, which may be longer */
  const frame = $derived.by(() => {
    const { width, height } = editor.doc
    const across = place.page?.width ?? width
    return fixedPlace(editor.doc, { width: across, height: (across * height) / width })
  })
  /** screen px of one scene unit */
  const scale = $derived(frame.unit)
  const chosen = $derived(objects.find((o) => o.element.id === picked)?.element)

  const box = (el: CanvasElement) => {
    const b = fixedBox(el, frame)
    return [
      `left:${place.page!.left - place.view!.left + b.left}px`,
      `top:${place.page!.top - place.view!.top + b.top}px`,
      `width:${b.width}px`,
      `height:${b.height}px`,
      `transform:rotate(${el.rotation}deg)`,
    ].join(';')
  }

  const tenth = (v: number) => Math.round(v * 10) / 10
  const pointAt = (e: { clientX: number; clientY: number }) => ({
    x: (e.clientX - place.page!.left - frame.left) / scale,
    y: (e.clientY - place.page!.top) / scale,
  })

  function drag(e: PointerEvent, change: (dx: number, dy: number, e: PointerEvent) => Change) {
    if (e.button !== 0) return
    e.stopPropagation()
    startDrag(e, {
      onStart: () => editor.beginGesture(),
      onMove: (dx, dy, ev) => {
        const next = Object.entries(change(dx / scale, dy / scale, ev))
        onChange(Object.fromEntries(next.map(([key, v]) => [key, tenth(v)])))
      },
      onEnd: () => editor.endGesture(),
    })
  }

  function move(e: PointerEvent, el: CanvasElement) {
    if (e.button === 0) onPick(el.id)
    drag(e, (dx, dy) => ({ x: el.x + dx, y: el.y + dy }))
  }

  function resize(e: PointerEvent, el: CanvasElement, handle: HandleId) {
    drag(e, (_dx, _dy, ev) =>
      resizeRotatedRect(el, handle, pointAt(ev), {
        keepAspect: keepAspectFor(el, handle, ev.shiftKey),
        fromCenter: ev.ctrlKey || ev.metaKey,
      }),
    )
  }

  function turn(e: PointerEvent, el: CanvasElement) {
    const center = rectCenter(el)
    const start = angleFrom(center, pointAt(e))
    let rotation = el.rotation
    drag(e, (_dx, _dy, ev) => {
      const next = settledTurn(el.rotation + angleFrom(center, pointAt(ev)) - start, ev.shiftKey)
      // the short way from the last angle, not from 0° to 360°: the show turns from one stop's
      // number to the next one's
      rotation += normalizeDeg(next - rotation + 180) - 180
      return { rotation }
    })
  }

  function key(e: KeyboardEvent, id: string) {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return
    e.preventDefault()
    e.stopPropagation()
    onPick(id)
    onRemove()
  }

  /** over the slide, on the mode's own surface */
  const toSurface = (node: HTMLElement) => {
    document.querySelector('[data-fly-through-canvas]')?.append(node)
    return () => node.remove()
  }
</script>

{#if place.page && place.view && !flyThroughView.previewing}
  <div class="fixed-overlay" {@attach toSurface} data-fixed-overlay>
    {#each objects as { label, element } (element.id)}
      <button
        type="button"
        class="object"
        data-fixed-box={element.id}
        aria-label={label}
        aria-pressed={element.id === picked}
        style={box(element)}
        style:pointer-events={element.opacity > 0 ? undefined : 'none'}
        onpointerdown={(e) => move(e, element)}
        onclick={() => onPick(element.id)}
        onkeydown={(e) => key(e, element.id)}
      ></button>
    {/each}
    {#if chosen}
      <!-- above every box, so an object under another one keeps its handles -->
      <div class="frame" data-fixed-frame style={box(chosen)}>
        {#each handlesFor(chosen, false) as handle (handle)}
          <div
            role="presentation"
            class="artboard-handle"
            style={handleStyle(handle)}
            data-handle={handle}
            onpointerdown={(e) => resize(e, chosen, handle)}
          ></div>
        {/each}
        <div
          role="presentation"
          class="artboard-rotate-handle turn"
          data-fixed-turn
          title={t('Rotate')}
          onpointerdown={(e) => turn(e, chosen)}
        ></div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .fixed-overlay {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }

  .object,
  .frame {
    position: absolute;
    box-sizing: border-box;
  }

  .object {
    border: 1px solid transparent;
    background: none;
    padding: 0;
    cursor: move;
    pointer-events: auto;
    touch-action: none;
  }

  .object:hover,
  .object:focus-visible {
    border-color: var(--ab-accent);
    outline: none;
  }

  .frame {
    border: 2px solid var(--ab-accent);
  }

  .frame > div {
    touch-action: none;
  }

  .turn {
    bottom: -28px;
    left: 50%;
    margin-left: -9px;
  }
</style>
