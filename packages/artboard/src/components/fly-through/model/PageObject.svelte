<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../../store/editorStore.svelte'
  import { startDrag } from '../../../utils/drag'
  import { t } from '../../../i18n'
  import type { ModelPose } from '../../../types-fly-through'
  import { onSphere } from '../../../fly-through/model/pose'
  import type { FlyThroughLive } from '../../../fly-through/model/live'
  import { dragPose, type GizmoHandle } from './gizmo'
  import { editStop, flyThroughFrame, flyThroughObject } from './object'

  /**
   * The 3D object in Page mode (docs/spec/fly-through.md, 4.2): a press on the object's sphere
   * that lands on no element selects it on any slide; its gizmo (move inside, size at the
   * corner, turn on the equator, the meridian and the ring) sets this slide's pose in one undo
   * step, drawn live while it is dragged. Escape, or selecting an element, clears it.
   */
  const stop = $derived(editor.doc.pages[editor.pageIndex]?.id)
  const object = $derived(flyThroughObject(editor.doc, {}, stop))
  let selected = $state(false)
  let draft = $state.raw<ModelPose | null>(null)
  const pose = $derived(draft ?? object?.pose)
  let node = $state<HTMLElement>()
  let liveHost = $state<HTMLElement>()

  $effect(() => {
    // an element selected: the object is no longer the selection
    if (editor.selection.length) selected = false
  })
  $effect(() => {
    if (!object) selected = false
  })

  const pagePoint = (e: { clientX: number; clientY: number }, viewport: Element) => {
    const box = viewport.getBoundingClientRect()
    return {
      x: (e.clientX - box.left - editor.pan.x) / editor.zoom,
      y: (e.clientY - box.top - editor.pan.y) / editor.zoom,
    }
  }

  // presses reach the viewport first here: an element under the press keeps it
  $effect(() => {
    const viewport = node?.closest('.artboard-viewport')
    if (!viewport) return
    const press = (e: PointerEvent) => {
      if (e.button !== 0 || !object) return
      const on = e.target as Element
      if (on.closest('[data-fly-through-gizmo]')) return
      if (on.closest('[data-el-id]') || !onSphere(object.pose, ...xy(pagePoint(e, viewport)))) {
        selected = false
        return
      }
      e.stopPropagation()
      e.preventDefault()
      editor.clearSelection()
      selected = true
      grab(e, 'move')
    }
    viewport.addEventListener('pointerdown', press as EventListener, true)
    return () => viewport.removeEventListener('pointerdown', press as EventListener, true)
  })
  const xy = (p: { x: number; y: number }): [number, number] => [p.x, p.y]

  $effect(() => {
    if (!selected) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') selected = false
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  /** the live view while a drag runs: three.js loads on the first drag only */
  let live: FlyThroughLive | null = null
  const startLive = async () => {
    if (!object || !liveHost) return
    try {
      const { flyThroughLive } = await import('../../../fly-through/model/live')
      const made = await flyThroughLive(liveHost, object.flyThrough, flyThroughFrame(editor.doc), {
        pixelRatio: Math.min(2, globalThis.devicePixelRatio || 1),
        seed: object.flyThrough.seed ?? 1,
      })
      if (draft === null) return made.dispose()
      live = made
      live.draw({ ...draft, burst: 0, sx: 1, sy: 1 })
    } catch {
      // no WebGL: the gizmo still moves, the poster follows on release
    }
  }

  const grab = (e: PointerEvent, handle: GizmoHandle) => {
    const viewport = node?.closest('.artboard-viewport')
    if (!object || !stop || !viewport) return
    const start = object.pose
    const from = pagePoint(e, viewport)
    const page = stop
    startDrag(e, {
      threshold: 1,
      onStart: () => {
        draft = start
        void startLive()
      },
      onMove: (_dx, _dy, ev) => {
        draft = dragPose(handle, start, from, pagePoint(ev, viewport))
        live?.draw({ ...draft, burst: 0, sx: 1, sy: 1 })
      },
      onEnd: (moved) => {
        const done = draft
        draft = null
        live?.dispose()
        live = null
        if (!moved || !done) return
        editStop({}, page, { pose: done })
        const now = flyThroughObject(editor.doc, {}, page)
        if (now)
          void import('../../../fly-through/model/refresh').then((m) =>
            m.refreshFlyThroughPosters(now.flyThrough, now.track),
          )
      },
    })
  }
  const press = (handle: GizmoHandle) => (e: PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    grab(e, handle)
  }
</script>

<div bind:this={node} class="fly-through-object" data-fly-through-object hidden={!object}>
  {#if draft && object}
    {@const frame = flyThroughFrame(editor.doc)}
    <!-- the object drawn live at the dragged pose, over the page -->
    <div
      bind:this={liveHost}
      class="live"
      style:left="{editor.pan.x}px"
      style:top="{editor.pan.y}px"
      style:width="{frame.width * editor.zoom}px"
      style:height="{frame.height * editor.zoom}px"
    ></div>
  {/if}
  {#if selected && pose}
    {@const r = (pose.size / 2) * editor.zoom}
    {@const pad = 14}
    <svg
      class="gizmo"
      data-fly-through-gizmo
      role="group"
      aria-label={t('3D object|fly-through kind')}
      style:left="{editor.pan.x + pose.x * editor.zoom - r - pad}px"
      style:top="{editor.pan.y + pose.y * editor.zoom - r - pad}px"
      width={2 * (r + pad)}
      height={2 * (r + pad)}
      viewBox="{-r - pad} {-r - pad} {2 * (r + pad)} {2 * (r + pad)}"
    >
      <g
        role="button"
        tabindex="-1"
        aria-label={t('Move|3D object gizmo')}
        class="move"
        onpointerdown={press('move')}
      >
        <circle {r} class="sphere" />
      </g>
      <g
        role="button"
        tabindex="-1"
        aria-label={t('Turn|3D object gizmo')}
        onpointerdown={press('turn-y')}
      >
        <ellipse rx={r} ry={r * 0.28} class="hit" />
        <ellipse rx={r} ry={r * 0.28} class="ring y" />
      </g>
      <g
        role="button"
        tabindex="-1"
        aria-label={t('Turn|3D object gizmo')}
        onpointerdown={press('turn-x')}
      >
        <ellipse rx={r * 0.28} ry={r} class="hit" />
        <ellipse rx={r * 0.28} ry={r} class="ring x" />
      </g>
      <g
        role="button"
        tabindex="-1"
        aria-label={t('Turn|3D object gizmo')}
        onpointerdown={press('turn-z')}
      >
        <circle r={r + pad / 2} class="hit" />
        <circle r={r + pad / 2} class="ring z" />
      </g>
      <rect
        role="button"
        tabindex="-1"
        aria-label={t('Resize|3D object gizmo')}
        class="size"
        x={r * Math.SQRT1_2 - 5}
        y={r * Math.SQRT1_2 - 5}
        width="10"
        height="10"
        onpointerdown={press('size')}
      />
    </svg>
  {/if}
</div>

<style>
  .fly-through-object {
    position: absolute;
    inset: 0;
    pointer-events: none;
    z-index: 5;
  }
  .live {
    position: absolute;
    pointer-events: none;
  }
  .gizmo {
    position: absolute;
    overflow: visible;
    pointer-events: none;
  }
  .sphere {
    fill: transparent;
    stroke: var(--color-brand-600);
    stroke-width: 1.5;
    stroke-dasharray: 4 3;
    pointer-events: all;
    cursor: move;
  }
  .hit {
    fill: none;
    stroke: transparent;
    stroke-width: 10;
    pointer-events: stroke;
    cursor: grab;
  }
  .ring {
    fill: none;
    stroke-width: 1.5;
    pointer-events: none;
  }
  .ring.x {
    stroke: var(--color-danger);
  }
  .ring.y {
    stroke: var(--color-brand-600);
  }
  .ring.z {
    stroke: var(--color-ink-500);
  }
  .size {
    fill: var(--color-surface);
    stroke: var(--color-brand-600);
    stroke-width: 1.5;
    pointer-events: all;
    cursor: nwse-resize;
  }
</style>
