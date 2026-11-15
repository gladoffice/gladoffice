<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Model3dCamera, Model3dElement } from '../types'
  import { canvasHost } from '../components/canvas/host'
  import { findElement } from '../utils/pages'
  import { stopOrbit } from './ui.svelte'
  import type { LiveView } from './live'

  /**
   * Turning a 3D model (docs/spec/scene3d-embed.md, On the canvas): drag turns it, the wheel
   * moves the camera nearer or farther. The camera changes in the document once, in one
   * undo step, when the turn ends.
   */
  let { el }: { el: Model3dElement } = $props()

  const id = untrack(() => el.id)
  let camera = $state.raw<Model3dCamera>(untrack(() => el.camera))
  let view = $state.raw<LiveView | null>(null)
  let host = $state<HTMLDivElement>()
  // the camera's ranges come with the live view (core's maths load on use)
  let clampCamera: ((c: Model3dCamera) => Model3dCamera) | null = null

  $effect(() => {
    const box = host
    if (!box) return
    let gone = false
    let made: LiveView | null = null
    const ratio = (globalThis.devicePixelRatio || 1) * untrack(() => canvasHost.zoom())
    void import('./live')
      .then(({ liveView, clampCamera: clamp }) => {
        clampCamera = clamp
        return liveView(
          box,
          untrack(() => el),
          ratio,
        )
      })
      .then((v) => {
        if (gone) v.dispose()
        else view = made = v
      })
      // no WebGL: the poster stays and the turn ends
      .catch(() => stopOrbit())
    box.focus()
    return () => {
      gone = true
      made?.dispose()
      commit()
    }
  })
  $effect(() => view?.setCamera(camera))

  /** the camera into the document, one undo step, when it changed */
  function commit() {
    const next = camera
    canvasHost.mapDocument((doc) => {
      for (const page of doc.pages) {
        const target = findElement(page, id)
        if (target?.type !== 'model3d') continue
        if (JSON.stringify(target.camera) !== JSON.stringify(next)) target.camera = next
        return
      }
    })
  }

  let drag: { x: number; y: number } | null = null
  const down = (e: PointerEvent) => {
    e.stopPropagation()
    if (e.button !== 0) return
    drag = { x: e.clientX, y: e.clientY }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    if (!drag || !clampCamera) return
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
    e.stopPropagation()
    if (!clampCamera) return
    camera = clampCamera({ ...camera, distance: camera.distance * Math.exp(e.deltaY * 0.001) })
  }
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    stopOrbit()
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Drag and the wheel turn the model; Escape ends.) -->
<div
  bind:this={host}
  class="artboard-model3d-orbit"
  role="application"
  tabindex="-1"
  data-model3d-orbit
  style:width="100%"
  style:height="100%"
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
  onwheel={wheel}
  onkeydown={key}
  ondblclick={(e) => e.stopPropagation()}
></div>
