<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  @component
  Anchors, handles and the path outline of every edited path, drawn in world
  space with screen-constant sizes. Interaction lives in `NodeEditing`; the
  `data-anchor`, `data-handle` and `data-segment` attributes are what it and
  the structural edits hit-test against.
-->
<svelte:options namespace="svg" />

<script module lang="ts">
  import type { EditableSubpath } from '../../engine/path-edit'
  import { segmentCount } from '../../engine/path-edit'
  import { applyMatrix } from '../../model/geometry'
  import type { Matrix } from '../../model/geometry'
  import type { EditedPath } from '../../hooks/NodeEditing.svelte'
  import type { AnchorSelection } from '../../store/editor.svelte'

  function number(value: number): string {
    return String(Number(value.toFixed(3)))
  }

  function segmentData(subpath: EditableSubpath, index: number, matrix: Matrix): string {
    const from = subpath.anchors[index]
    const to = subpath.anchors[(index + 1) % subpath.anchors.length]
    const start = applyMatrix(matrix, from.point)
    const end = applyMatrix(matrix, to.point)
    const move = `M${number(start.x)} ${number(start.y)}`
    if (from.handleOut === null && to.handleIn === null) {
      return `${move} L${number(end.x)} ${number(end.y)}`
    }
    const control1 = applyMatrix(matrix, from.handleOut ?? from.point)
    const control2 = applyMatrix(matrix, to.handleIn ?? to.point)
    return (
      `${move} C${number(control1.x)} ${number(control1.y)}` +
      ` ${number(control2.x)} ${number(control2.y)} ${number(end.x)} ${number(end.y)}`
    )
  }

  /** Selected anchors plus their immediate neighbours: the ones that show handles. */
  function handleIndices(subpath: EditableSubpath, selectedIndices: Set<number>): Set<number> {
    const result = new Set<number>()
    const total = subpath.anchors.length
    for (const index of selectedIndices) {
      result.add(index)
      const previous = index - 1
      const next = index + 1
      if (previous >= 0) result.add(previous)
      else if (subpath.closed) result.add(total - 1)
      if (next < total) result.add(next)
      else if (subpath.closed) result.add(0)
    }
    return result
  }
</script>

<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  const editor = getEditor()
  let {
    paths,
    selected,
    zoom,
    coarse = false,
  }: {
    paths: EditedPath[]
    selected: AnchorSelection[]
    zoom: number
    /** a coarse pointer: every hit target is 44 px (docs/spec/svg-editor.md, Look) */
    coarse?: boolean
  } = $props()

  // transparent targets in screen px: anchors r 11, handles r 10, segments 16 wide
  const anchorHit = $derived((coarse ? 22 : 11) / zoom)
  const handleHit = $derived((coarse ? 22 : 10) / zoom)
  const segmentHit = $derived((coarse ? 44 : 16) / zoom)
</script>

<!-- SPDX-License-Identifier: Apache-2.0 -->

{#if paths.length > 0}
  <g class="node-edit-overlay">
    {#each paths as { nodeId, path, matrix } (nodeId)}
      <g>
        {#each path.subpaths as subpath, subpathIndex (subpathIndex)}
          {@const selectedIndices = new Set(
            selected
              .filter((anchor) => anchor.nodeId === nodeId && anchor.subpath === subpathIndex)
              .map((anchor) => anchor.index),
          )}
          {@const withHandles = handleIndices(subpath, selectedIndices)}
          {@const points = subpath.anchors.map((anchor) => applyMatrix(matrix, anchor.point))}
          <g>
            {#each { length: segmentCount(subpath) }, index (index)}
              {@const d = segmentData(subpath, index, matrix)}
              <g data-segment="{nodeId}:{subpathIndex}:{index}">
                <path class="node-edit-hit" {d} stroke-width={segmentHit} />
                <path class="node-edit-outline" {d} stroke-width={1 / zoom} />
              </g>
            {/each}
            <!-- anchor targets under the handles, drawn anchors above both -->
            {#each points as point, index (index)}
              <circle
                class="canvas-hit"
                cx={point.x}
                cy={point.y}
                r={anchorHit}
                data-anchor="{nodeId}:{subpathIndex}:{index}"
              />
            {/each}
            {#each subpath.anchors as anchor, index (index)}
              {#if withHandles.has(index)}
                {#each ['in', 'out'] as const as side (side)}
                  {@const handle = side === 'in' ? anchor.handleIn : anchor.handleOut}
                  {#if handle}
                    {@const end = applyMatrix(matrix, handle)}
                    <g>
                      <line
                        class="node-edit-handle-line"
                        x1={points[index].x}
                        y1={points[index].y}
                        x2={end.x}
                        y2={end.y}
                        stroke-width={1 / zoom}
                      />
                      <circle
                        class="canvas-hit"
                        cx={end.x}
                        cy={end.y}
                        r={handleHit}
                        data-handle="{nodeId}:{subpathIndex}:{index}:{side}"
                      />
                      <circle
                        class="node-edit-handle"
                        cx={end.x}
                        cy={end.y}
                        r={3.5 / zoom}
                        stroke-width={1 / zoom}
                        data-handle="{nodeId}:{subpathIndex}:{index}:{side}"
                      />
                    </g>
                  {/if}
                {/each}
              {/if}
            {/each}
            {#each subpath.anchors as anchor, index (index)}
              {@const size = 9 / zoom}
              <g
                class={['node-edit-anchor', selectedIndices.has(index) && 'is-selected']}
                data-anchor="{nodeId}:{subpathIndex}:{index}"
              >
                {#if anchor.kind === 'corner'}
                  <rect
                    x={points[index].x - size / 2}
                    y={points[index].y - size / 2}
                    width={size}
                    height={size}
                    stroke-width={1 / zoom}
                  />
                {:else}
                  <circle
                    cx={points[index].x}
                    cy={points[index].y}
                    r={size / 2}
                    stroke-width={1 / zoom}
                  />
                {/if}
                {#if anchor.kind === 'symmetric'}
                  <circle
                    class="node-edit-anchor-dot"
                    cx={points[index].x}
                    cy={points[index].y}
                    r={1 / zoom}
                  />
                {/if}
              </g>
            {/each}
          </g>
        {/each}
      </g>
    {/each}
  </g>
{/if}
