<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor, findElement } from '../../store/editorStore.svelte'
  import { absoluteCommands, pathVertices } from '../../utils/pathCommands'
  import { pagePlacement } from '../../utils/transform'
  import { startDrag } from '../../utils/drag'
  import { t } from '../../i18n'

  /** Edit Points: a handle on every vertex of the shape's outline; drag one to move it. */
  const el = $derived.by(() => {
    const found = editor.pointsId ? findElement(editor.page, editor.pointsId) : undefined
    return found?.type === 'shape' && found.path ? found : undefined
  })
  const place = $derived(el ? pagePlacement(editor.page, el.id) : null)
  const vertices = $derived(el?.path ? pathVertices(absoluteCommands(el.path)) : [])

  const beginDrag = (e: PointerEvent, index: number, x: number, y: number) => {
    if (!el || !place) return
    e.stopPropagation()
    e.preventDefault()
    const [id, w, h, rad] = [el.id, place.width, place.height, (place.rotation * Math.PI) / 180]
    const [sx, sy] = [el.flipH ? -1 : 1, el.flipV ? -1 : 1]
    startDrag(e, {
      threshold: 1,
      onMove: (dx, dy) => {
        // screen px → the box's own axes → the 0 0 100 100 viewBox
        const px = dx / editor.zoom
        const py = dy / editor.zoom
        const lx = px * Math.cos(rad) + py * Math.sin(rad)
        const ly = -px * Math.sin(rad) + py * Math.cos(rad)
        editor.moveShapeVertex(id, index, x + (sx * lx * 100) / w, y + (sy * ly * 100) / h)
      },
    })
  }
</script>

{#if el && place}
  {@const { zoom, pan } = editor}
  <div
    class="artboard-points-frame"
    data-edit-points
    style:position="absolute"
    style:left="{pan.x + place.x * zoom}px"
    style:top="{pan.y + place.y * zoom}px"
    style:width="{place.width * zoom}px"
    style:height="{place.height * zoom}px"
    style:transform={place.rotation ? `rotate(${place.rotation}deg)` : undefined}
    style:z-index="6"
  >
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style:width="100%"
      style:height="100%"
      style:overflow="visible"
      style:pointer-events="none"
      style:transform="scale({el.flipH ? -1 : 1}, {el.flipV ? -1 : 1})"
    >
      <path d={el.path} fill="none" vector-effect="non-scaling-stroke" />
    </svg>
    {#each vertices as v (v.index)}
      <button
        type="button"
        aria-label={t('Point {n}', { n: v.index + 1 })}
        data-point={v.index}
        class="artboard-point"
        style:left="{el.flipH ? 100 - v.x : v.x}%"
        style:top="{el.flipV ? 100 - v.y : v.y}%"
        onpointerdown={(e) => beginDrag(e, v.index, v.x, v.y)}
      ></button>
    {/each}
  </div>
{/if}
