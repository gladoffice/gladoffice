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
  }: {
    project: Project
    zoom: number
    toProjectPoint: (clientX: number, clientY: number) => Vec2
    /** a coarse pointer: every hit target is 44 px (docs/spec/svg-editor.md, Look) */
    coarse?: boolean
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

  let drag: { name: string; start: ShapeNode; mergeKey: string } | null = null

  function begin(name: string, event: PointerEvent) {
    if (!shape) return
    event.preventDefault()
    event.stopPropagation()
    ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
    drag = { name, start: shape, mergeKey: nextMergeKey('adjust') }
  }

  function move(event: PointerEvent) {
    const kit = shapeKit.current
    if (!drag || !kit) return
    event.stopPropagation()
    const inverse = invertMatrix(getNodeWorldMatrix(project, drag.start.id))
    if (!inverse) return
    const local = applyMatrix(inverse, toProjectPoint(event.clientX, event.clientY))
    const adjust = kit.adjustFromHandle(drag.start, drag.name, local)
    if (!adjust) return
    const { d } = kit.shapeOutline(drag.start.shapeId, drag.start.width, drag.start.height, adjust)
    const command = SetNodePropsCommand([drag.start.id], forAll({ adjust, d }))
    command.mergeKey = drag.mergeKey
    command.label = 'Adjust shape'
    editor.document.execute(command)
  }

  function end(event: PointerEvent) {
    if (!drag) return
    event.stopPropagation()
    drag = null
  }
</script>

{#each handles as handle (handle.name)}
  <g
    class="shape-adjust"
    data-adjust={handle.name}
    role="presentation"
    onpointerdown={(event) => begin(handle.name, event)}
    onpointermove={move}
    onpointerup={end}
    onpointercancel={end}
  >
    <rect
      class="canvas-hit"
      x={handle.x - hit / 2}
      y={handle.y - hit / 2}
      width={hit}
      height={hit}
    />
    <rect
      class="shape-adjust-handle"
      x={handle.x - size / 2}
      y={handle.y - size / 2}
      width={size}
      height={size}
      transform="rotate(45 {handle.x} {handle.y})"
      vector-effect="non-scaling-stroke"
    />
  </g>
{/each}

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
