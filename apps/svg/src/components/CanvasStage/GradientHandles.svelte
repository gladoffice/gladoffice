<!-- SPDX-License-Identifier: Apache-2.0 -->
<svelte:options namespace="svg" />

<script lang="ts">
  import { nextMergeKey } from '../../hooks/canvas-interaction-helpers'
  import { applyMatrix, getNodeWorldMatrix, invertMatrix, parentIndex } from '../../model/geometry'
  import { isGradient, type GradientPaint, type Project, type Vec2 } from '../../model/types'
  import { forAll, SetNodePropsCommand } from '../../store/commands'
  import { getEditor } from '../../store/editor.svelte'
  import { isEditableNode } from '../../store/node-edit-actions'

  /** The fill's gradient on the canvas (docs/spec/svg-editor.md, Gradient handles). */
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

  type HandleName = 'from' | 'to' | 'center' | 'radius'

  const editor = getEditor()
  /** the shortest radius a drag leaves: a gradient has none of 0 */
  const MIN_RADIUS = 0.1

  const target = $derived.by(() => {
    const ids = editor.selection.selectedIds
    const node = ids.length === 1 ? project.nodes[ids[0]!] : undefined
    if (!node || !isGradient(node.fill) || !node.fill.stops.length) return null
    const parents = parentIndex(project)
    if (!isEditableNode(project, node.id, parents)) return null
    return { id: node.id, fill: node.fill, world: getNodeWorldMatrix(project, node.id, parents) }
  })
  /** where on its circle the radius handle is: to the right, then where it was dragged to */
  let angle = $state(0)

  const points = $derived(target ? handlePoints(target.fill, angle) : [])
  const handles = $derived(
    points.map((point) => ({ name: point.name, ...applyMatrix(target!.world, point) })),
  )
  const size = $derived(10 / zoom)
  const hit = $derived((coarse ? 44 : 24) / zoom)

  function handlePoints(fill: GradientPaint, turned: number): Array<Vec2 & { name: HandleName }> {
    if (fill.kind === 'linear-gradient')
      return [
        { name: 'from', ...fill.from },
        { name: 'to', ...fill.to },
      ]
    const { center, radius } = fill
    return [
      { name: 'center', ...center },
      {
        name: 'radius',
        x: center.x + radius * Math.cos(turned),
        y: center.y + radius * Math.sin(turned),
      },
    ]
  }

  function dragged(fill: GradientPaint, name: HandleName, at: Vec2): GradientPaint {
    if (fill.kind === 'linear-gradient') return { ...fill, [name]: at }
    const { center, focal } = fill
    if (name === 'radius') {
      angle = Math.atan2(at.y - center.y, at.x - center.x)
      return { ...fill, radius: Math.max(MIN_RADIUS, Math.hypot(at.x - center.x, at.y - center.y)) }
    }
    // the highlight keeps its place in the circle
    const moved = focal && { x: focal.x + at.x - center.x, y: focal.y + at.y - center.y }
    return { ...fill, center: at, ...(moved ? { focal: moved } : {}) }
  }

  let drag: {
    name: HandleName
    id: string
    mergeKey: string
    grab: Vec2
    pointer: number
  } | null = null

  function localPoint(event: PointerEvent): Vec2 | null {
    const inverse = target && invertMatrix(target.world)
    return inverse ? applyMatrix(inverse, toProjectPoint(event.clientX, event.clientY)) : null
  }

  function begin(event: PointerEvent) {
    const name = (event.target as Element).getAttribute('data-gradient-handle')
    // a middle-button or Space drag pans the canvas (CanvasInteraction)
    if (!target || event.button !== 0 || spacePressed) return
    const handle = points.find((point) => point.name === name)
    const at = localPoint(event)
    if (!at || !handle) return
    event.preventDefault()
    // neither the canvas nor the open picker, which a press outside closes, sees it
    event.stopPropagation()
    ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
    drag = {
      name: handle.name,
      id: target.id,
      mergeKey: nextMergeKey('gradient'),
      grab: { x: handle.x - at.x, y: handle.y - at.y },
      pointer: event.pointerId,
    }
  }

  function move(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return
    event.stopPropagation()
    const { name, grab } = drag
    const at = localPoint(event)
    // undone or changed from outside while it is dragged: the point may be gone
    if (!at || target?.id !== drag.id || !points.some((point) => point.name === name)) return
    const fill = dragged(target.fill, name, { x: at.x + grab.x, y: at.y + grab.y })
    const command = SetNodePropsCommand([drag.id], forAll({ fill }))
    command.mergeKey = drag.mergeKey
    command.label = 'Move gradient'
    editor.document.execute(command)
  }

  function end(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return
    event.stopPropagation()
    drag = null
  }
</script>

<g
  class="gradient-handles"
  role="presentation"
  onpointerdown={begin}
  onpointermove={move}
  onpointerup={end}
  onpointercancel={end}
>
  {#if target?.fill.kind === 'radial-gradient'}
    {@const { a, b, c, d, e, f } = target.world}
    <circle
      class="gradient-line"
      cx={target.fill.center.x}
      cy={target.fill.center.y}
      r={target.fill.radius}
      transform="matrix({a} {b} {c} {d} {e} {f})"
      vector-effect="non-scaling-stroke"
    />
  {/if}
  {#if handles.length === 2}
    <line
      class="gradient-line"
      x1={handles[0]!.x}
      y1={handles[0]!.y}
      x2={handles[1]!.x}
      y2={handles[1]!.y}
      vector-effect="non-scaling-stroke"
    />
  {/if}
  <!-- every target before every handle, so a target never covers a handle (as SelectionOverlay) -->
  {#each handles as handle (handle.name)}
    <circle
      class="canvas-hit"
      data-gradient-handle={handle.name}
      cx={handle.x}
      cy={handle.y}
      r={hit / 2}
    />
  {/each}
  {#each handles as handle (handle.name)}
    <circle
      class="gradient-handle"
      data-gradient-handle={handle.name}
      cx={handle.x}
      cy={handle.y}
      r={size / 2}
      vector-effect="non-scaling-stroke"
    />
  {/each}
</g>

<style>
  .gradient-handles {
    cursor: pointer;
  }

  .gradient-line {
    fill: none;
    stroke: var(--svg-select);
    stroke-width: 1.4;
    pointer-events: none;
  }

  .gradient-handle {
    fill: var(--svg-handle);
    stroke: var(--svg-select);
    stroke-width: 2;
  }
</style>
