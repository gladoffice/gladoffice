<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { clampCamera, type Model3dCamera } from '@gladoffice/scene3d-core/embed'
  import type { LiveView } from '@gladoffice/scene3d-core/embed/live'

  /**
   * Turning a 3D picture (docs/spec/docs-model3d.md, Editor): a live view over the picture;
   * drag turns the model, the wheel moves the camera nearer or farther. Done, Escape or a
   * press outside ends the turn with the camera (null: nothing changes, as without WebGL).
   */
  let {
    glb,
    camera: start,
    matrix,
    picture,
    doneLabel,
    onEnd,
  }: {
    glb: Uint8Array
    camera: Model3dCamera
    matrix?: number[]
    /** the picture the view covers */
    picture: HTMLElement
    doneLabel: string
    onEnd(camera: Model3dCamera | null): void
  } = $props()

  let camera = $state.raw<Model3dCamera>(untrack(() => start))
  let view = $state.raw<LiveView | null>(null)
  let host = $state<HTMLDivElement>()
  let root = $state<HTMLDivElement>()
  let box = $state({ left: 0, top: 0, width: 0, height: 0 })

  // the overlay follows the picture while the page scrolls
  $effect(() => {
    let frame = 0
    const place = () => {
      const r = picture.getBoundingClientRect()
      if (
        r.left !== box.left ||
        r.top !== box.top ||
        r.width !== box.width ||
        r.height !== box.height
      )
        box = { left: r.left, top: r.top, width: r.width, height: r.height }
      frame = requestAnimationFrame(place)
    }
    place()
    return () => cancelAnimationFrame(frame)
  })

  $effect(() => {
    const target = host
    if (!target) return
    let gone = false
    let made: LiveView | null = null
    const model = untrack(() => ({ glb, camera, ...(matrix ? { matrix } : {}) }))
    void import('@gladoffice/scene3d-core/embed/live')
      .then(({ liveView }) => liveView(target, model, globalThis.devicePixelRatio || 1))
      .then((v) => {
        if (gone) v.dispose()
        else view = made = v
      })
      // no WebGL: the poster stays and the turn ends
      .catch(() => onEnd(null))
    target.focus()
    return () => {
      gone = true
      made?.dispose()
    }
  })
  $effect(() => view?.setCamera(camera))

  // a press anywhere else ends the turn
  $effect(() => {
    const outside = (e: PointerEvent) => {
      if (root && !root.contains(e.target as Node)) onEnd(camera)
    }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  })

  let drag: { x: number; y: number } | null = null
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    drag = { x: e.clientX, y: e.clientY }
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    if (!drag) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    drag = { x: e.clientX, y: e.clientY }
    camera = clampCamera({
      ...camera,
      azimuth: camera.azimuth - dx * 0.5,
      elevation: camera.elevation + dy * 0.5,
    })
  }
  const up = () => (drag = null)
  const wheel = (e: WheelEvent) => {
    e.preventDefault()
    camera = clampCamera({ ...camera, distance: camera.distance * Math.exp(e.deltaY * 0.001) })
  }
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' && e.key !== 'Enter') return
    e.preventDefault()
    e.stopPropagation()
    onEnd(camera)
  }
</script>

<div
  bind:this={root}
  class="docs-model3d-turn"
  data-model3d-turn
  style:left="{box.left}px"
  style:top="{box.top}px"
  style:width="{box.width}px"
  style:height="{box.height}px"
>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Drag and the wheel turn the model; Escape ends.) -->
  <div
    bind:this={host}
    class="docs-model3d-view"
    role="application"
    tabindex="-1"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onwheel={wheel}
    onkeydown={key}
  ></div>
  <button class="docs-model3d-done" onclick={() => onEnd(camera)}>{doneLabel}</button>
</div>

<style>
  .docs-model3d-turn {
    position: fixed;
    z-index: 30;
    outline: 2px solid var(--accent);
    background: transparent;
  }
  .docs-model3d-view {
    width: 100%;
    height: 100%;
    cursor: grab;
    touch-action: none;
  }
  .docs-model3d-view:active {
    cursor: grabbing;
  }
  .docs-model3d-done {
    position: absolute;
    right: 6px;
    bottom: 6px;
    padding: 2px 10px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
  }
  .docs-model3d-done:hover {
    background: var(--hover);
  }
</style>
