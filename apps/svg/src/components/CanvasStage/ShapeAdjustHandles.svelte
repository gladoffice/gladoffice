<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  import { nextMergeKey } from '../../hooks/canvas-interaction-helpers'
  import { applyMatrix, getNodeWorldMatrix, invertMatrix } from '../../model/geometry'
  import type { Project, ShapeNode, Vec2 } from '../../model/types'
  import { loadShapeKit, shapeKit } from '../../shapes/lazy.svelte'
  import { forAll, SetNodePropsCommand } from '../../store/commands'
  import { getEditor } from '../../store/editor.svelte'
  import { isEditableNode } from '../../store/node-edit-actions'

  /** A selected gallery shape's yellow handles (docs/spec/svg-editor.md, Basic shapes). */
  let {
    project,
    zoom,
    toProjectPoint,
    coarse = false,
    spacePressed = false,
  }: {
    project: Project
    zoom: number
    toProjectPoint: (clientX: number, clientY: number) => Vec2
    /** a coarse pointer: every hit target is 44 px (docs/spec/svg-editor.md, Look) */
    coarse?: boolean
    spacePressed?: boolean
  } = $props()

  const editor = getEditor()

  const shape = $derived.by(() => {
    const ids = editor.selection.selectedIds
    const node = ids.length === 1 ? project.nodes[ids[0]!] : undefined
    // not in a locked or hidden group either (node-edit-actions.ts)
    return node?.type === 'shape' &&
      editor.tool.active === 'select' &&
      isEditableNode(project, node.id)
      ? node
      : null
  })
  // a selected shape brings the gallery in, for its handles and its resize
  $effect(() => {
    if (shape) loadShapeKit().catch(() => {})
  })

  const world = $derived(shape ? getNodeWorldMatrix(project, shape.id) : null)
  const handles = $derived(
    shape && world && shapeKit.current
      ? shapeKit.current
          .shapeHandles(shape)
          .map((handle) => ({ name: handle.name, ...applyMatrix(world, handle) }))
      : [],
  )
  const size = $derived(10 / zoom)
  const hit = $derived((coarse ? 44 : 24) / zoom)

  let drag: {
    name: string
    start: ShapeNode
    mergeKey: string
    grab: Vec2
    pointer: number
  } | null = null

  function localPoint(event: PointerEvent): Vec2 | null {
    const inverse = shape && invertMatrix(getNodeWorldMatrix(project, shape.id))
    return inverse ? applyMatrix(inverse, toProjectPoint(event.clientX, event.clientY)) : null
  }

  function begin(event: PointerEvent) {
    const name = (event.target as Element).closest('[data-adjust]')?.getAttribute('data-adjust')
    // a middle-button or Space drag pans the canvas (CanvasInteraction)
    // a second finger on a handle neither takes over the drag nor reaches the canvas
    if (drag) return event.stopPropagation()
    if (!shape || !name || event.button !== 0 || spacePressed) return
    const at = localPoint(event)
    const handle = shapeKit.current?.shapeHandles(shape).find((h) => h.name === name)
    if (!at || !handle) return
    event.preventDefault()
    event.stopPropagation()
    ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
    // a press beside the diamond moves it by the pointer's motion, without a jump
    const grab = { x: handle.x - at.x, y: handle.y - at.y }
    drag = { name, start: shape, mergeKey: nextMergeKey('adjust'), grab, pointer: event.pointerId }
  }

  function move(event: PointerEvent) {
    const kit = shapeKit.current
    if (!drag || !kit || event.pointerId !== drag.pointer) return
    event.stopPropagation()
    const at = localPoint(event)
    if (!at) return
    const local = { x: at.x + drag.grab.x, y: at.y + drag.grab.y }
    const adjust = kit.adjustFromHandle(drag.start, drag.name, local)
    if (!adjust) return
    const { d } = kit.shapeOutline(drag.start.shapeId, drag.start.width, drag.start.height, adjust)
    const command = SetNodePropsCommand([drag.start.id], forAll({ adjust, d }))
    command.mergeKey = drag.mergeKey
    command.label = 'Adjust shape'
    editor.document.execute(command)
  }

  function end(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return
    event.stopPropagation()
    drag = null
  }
</script>

<!-- every target before every diamond, so a target never covers a diamond (as SelectionOverlay) -->
<g
  class="shape-adjust"
  role="presentation"
  onpointerdown={begin}
  onpointermove={move}
  onpointerup={end}
  onpointercancel={end}
>
  {#each handles as handle (handle.name)}
    <rect
      class="canvas-hit"
      data-adjust={handle.name}
      x={handle.x - hit / 2}
      y={handle.y - hit / 2}
      width={hit}
      height={hit}
    />
  {/each}
  {#each handles as handle (handle.name)}
    <rect
      class="shape-adjust-handle"
      data-adjust={handle.name}
      x={handle.x - size / 2}
      y={handle.y - size / 2}
      width={size}
      height={size}
      transform="rotate(45 {handle.x} {handle.y})"
      vector-effect="non-scaling-stroke"
    />
  {/each}
</g>

<style>
  .shape-adjust {
    cursor: pointer;
  }

  .shape-adjust-handle {
    fill: var(--svg-adjust);
    stroke: var(--svg-shadow);
    stroke-width: 1;
  }
</style>
