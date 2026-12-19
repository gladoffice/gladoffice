<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { model3dUi } from '../../model3d/ui.svelte'
  import { preview } from '../responsive/preview.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import type { CanvasElement, TableElement } from '../../types'
  import { connectorBox, connectorEnds, nearestSite } from '../../utils/connectors'
  import { ADJUSTABLE, adjustmentsOf } from '../../data/adjust'
  import { resizeColumn, resizeRow, scaleTable, scaleTableFrom } from '../../utils/table'
  import { scaleRunSizes, scaleTextFrom } from '../../text/runs'
  import { fitHeightToText, resizeTextBox, TEXT_HANDLES, type HandleId } from './textResize'
  import {
    angleFrom,
    normalizeDeg,
    rectCenter,
    resizeRotatedRect,
    unionRects,
    aabbOf,
    type Rect,
  } from '../../utils/geometry'
  import { pagePlacement, type Placement } from '../../utils/transform'
  import { startDrag } from '../../utils/drag'

  let { toPagePoint }: { toPagePoint: (x: number, y: number) => { x: number; y: number } } =
    $props()

  const HANDLE = 11 // screen px
  const ROTATE_OFFSET = 28

  function handlesFor(el: CanvasElement, nested: boolean): HandleId[] {
    if (nested) return []
    switch (el.type) {
      case 'text':
        return TEXT_HANDLES
      case 'line':
        // a connector is edited by its ends
        return el.connector ? [] : ['e', 'w']
      case 'group':
        return ['nw', 'ne', 'se', 'sw']
      default:
        return ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
    }
  }

  /** kinds whose corners keep their proportions unless Shift frees them (PowerPoint) */
  const KEEPS_ASPECT = new Set<CanvasElement['type']>(['image', 'media', 'text', 'group'])

  /** corners: shapes resize freely and Shift keeps proportions, pictures, videos, text
   *  boxes and groups the other way round; edges keep them with Shift (never a text's) */
  function keepAspectFor(el: CanvasElement, handle: HandleId, shift: boolean): boolean {
    if (handle.length === 2) return KEEPS_ASPECT.has(el.type) !== shift
    return el.type !== 'text' && shift
  }

  const cursorFor: Record<HandleId, string> = {
    n: 'ns-resize',
    s: 'ns-resize',
    e: 'ew-resize',
    w: 'ew-resize',
    nw: 'nwse-resize',
    se: 'nwse-resize',
    ne: 'nesw-resize',
    sw: 'nesw-resize',
  }

  /** where a handle sits on the frame: corners are dots, edges are bars */
  function handleStyle(h: HandleId): string {
    const s: string[] = [`cursor:${cursorFor[h]}`, 'position:absolute']
    if (h === 'n' || h === 's') {
      s.push(
        'left:50%',
        `margin-left:${-HANDLE * 1.1}px`,
        `width:${HANDLE * 2.2}px`,
        `height:${HANDLE * 0.7}px`,
        `${h === 'n' ? 'top' : 'bottom'}:${-HANDLE * 0.35}px`,
      )
    } else if (h === 'e' || h === 'w') {
      s.push(
        'top:50%',
        `margin-top:${-HANDLE * 1.1}px`,
        `height:${HANDLE * 2.2}px`,
        `width:${HANDLE * 0.7}px`,
        `${h === 'w' ? 'left' : 'right'}:${-HANDLE * 0.35}px`,
      )
    } else {
      s.push(
        `${h[0] === 'n' ? 'top' : 'bottom'}:${-HANDLE / 2}px`,
        `${h[1] === 'w' ? 'left' : 'right'}:${-HANDLE / 2}px`,
        `width:${HANDLE}px`,
        `height:${HANDLE}px`,
      )
    }
    return s.join(';')
  }

  let rotatingAngle = $state<number | null>(null)
  /** the site a dragged connector end is about to glue to (page px) */
  let glueAt = $state<{ x: number; y: number } | null>(null)
  let liveSize = $state<{ width: number; height: number } | null>(null)

  const placements = $derived(
    // a 3D model being turned shows no handles (docs/spec/scene3d-embed.md), nor does the
    // picture under Living Photo's marks (docs/spec/living-photo.md, 4.2)
    editor.croppingId || editor.pointsId || model3dUi.orbiting || editor.activePanel === 'living'
      ? []
      : editor.selection
          // hidden at the preview width: nothing to outline
          .filter((id) => !preview.layout?.boxes.get(id)?.hidden)
          .map((id) => ({ id, p: pagePlacement(preview.layout?.page ?? editor.page, id) }))
          .filter((x): x is { id: string; p: Placement } => !!x.p),
  )
  const single = $derived(placements.length === 1 ? placements[0] : null)
  const singleEl = $derived(
    single ? editor.selectedElements.find((e) => e.id === single.id) : undefined,
  )

  /** screen-space frame of a page-space box */
  function frame(r: Rect, rotation: number): string {
    const { zoom, pan } = editor
    return [
      'position:absolute',
      `left:${pan.x + r.x * zoom}px`,
      `top:${pan.y + r.y * zoom}px`,
      `width:${r.width * zoom}px`,
      `height:${r.height * zoom}px`,
      rotation ? `transform:rotate(${rotation}deg)` : '',
      'pointer-events:none',
    ].join(';')
  }

  // ─────────────────────────── adjustment handles

  /** the shape's yellow handles (a shape from the library with a parameter) */
  const adjustHandles = $derived.by(() => {
    const el = singleEl
    if (el?.type !== 'shape' || el.path || !single || single.p.nested) return []
    const a = adjustmentsOf(el.shapeId, el.adjust)
    return a ? ADJUSTABLE[el.shapeId]!.handles(a, el.width, el.height) : []
  })

  /** drags a yellow handle: the shape's adjustment follows (PowerPoint) */
  const beginAdjust = (name: string, e: PointerEvent) => {
    const el = singleEl
    if (el?.type !== 'shape') return
    e.stopPropagation()
    const def = ADJUSTABLE[el.shapeId]!
    const box = { x: el.x, y: el.y, w: el.width, h: el.height, rotation: el.rotation ?? 0 }
    startDrag(e, {
      threshold: 1,
      onStart: () => editor.beginGesture(),
      onMove: (_dx, _dy, ev) => {
        // the pointer in the shape's own px: turned back about its center, unflipped
        const p = toPagePoint(ev.clientX, ev.clientY)
        const a = (-box.rotation * Math.PI) / 180
        const cx = box.x + box.w / 2
        const cy = box.y + box.h / 2
        let dx = (p.x - cx) * Math.cos(a) - (p.y - cy) * Math.sin(a)
        let dy = (p.x - cx) * Math.sin(a) + (p.y - cy) * Math.cos(a)
        if (el.flipH) dx = -dx
        if (el.flipV) dy = -dy
        const x = dx + box.w / 2
        const y = dy + box.h / 2
        const values = def.move
          ? def.move(name, x, y, box.w, box.h, adjustmentsOf(el.shapeId, el.adjust)!)
          : { [name]: Math.round(def.set!(name, x, y, box.w, box.h)) }
        editor.updateElements(
          [el.id],
          (d) => {
            if (d.type === 'shape') d.adjust = { ...adjustmentsOf(d.shapeId, d.adjust), ...values }
          },
          { transient: true },
        )
      },
      onEnd: () => editor.endGesture(),
    })
  }

  // ─────────────────────────── single-element transforms

  /** drags one end of a connector; near a connection site it glues there */
  const beginConnectorEnd = (which: 'start' | 'end', e: PointerEvent) => {
    const el = singleEl
    if (el?.type !== 'line' || !el.connector) return
    e.stopPropagation()
    const fixed = connectorEnds(el)[which === 'start' ? 'end' : 'start']
    startDrag(e, {
      onStart: () => editor.beginGesture(),
      onMove: (_dx, _dy, ev) => {
        const pointer = toPagePoint(ev.clientX, ev.clientY)
        const snap = nearestSite(editor.page, pointer, 14 / editor.zoom, el.id)
        glueAt = snap?.at ?? null
        const moved = snap?.at ?? pointer
        const box = which === 'start' ? connectorBox(moved, fixed) : connectorBox(fixed, moved)
        editor.updateElements(
          [el.id],
          (d) => {
            if (d.type !== 'line' || !d.connector) return
            Object.assign(d, { x: box.x, y: box.y, width: box.width, height: box.height })
            d.connector.flipH = box.flipH || undefined
            d.connector.flipV = box.flipV || undefined
            if (snap) d.connector[which] = { id: snap.id, site: snap.site }
            else delete d.connector[which]
          },
          { transient: true },
        )
      },
      onEnd: () => {
        glueAt = null
        editor.endGesture()
      },
    })
  }

  const beginResize = (handle: HandleId, e: PointerEvent) => {
    const el = singleEl
    if (!el) return
    e.stopPropagation()
    const start = { x: el.x, y: el.y, width: el.width, height: el.height, rotation: el.rotation }
    const startChildren: CanvasElement[] | null =
      el.type === 'group' ? JSON.parse(JSON.stringify(el.children)) : null
    const startTable = el.type === 'table' ? (JSON.parse(JSON.stringify(el)) as TableElement) : null

    startDrag(e, {
      onStart: () => editor.beginGesture(),
      onMove: (_dx, _dy, ev) => {
        const pointer = toPagePoint(ev.clientX, ev.clientY)
        const next = resizeRotatedRect(start, handle, pointer, {
          keepAspect: keepAspectFor(el, handle, ev.shiftKey),
          // Ctrl/⌘ resizes about the centre, for every kind
          fromCenter: ev.ctrlKey || ev.metaKey,
          minW: el.type === 'line' ? 12 : 4,
        })
        const f = next.width / start.width
        liveSize = { width: next.width, height: next.height }
        editor.updateElements(
          [el.id],
          (draft) => {
            if (draft.type === 'text' && el.type === 'text') {
              resizeTextBox(draft, el, handle, next, !keepAspectFor(el, handle, ev.shiftKey))
              return
            }
            draft.x = next.x
            draft.y = next.y
            draft.width = next.width
            draft.height = next.height
            // a table's columns and rows stretch with its box
            if (draft.type === 'table' && startTable)
              scaleTableFrom(draft, startTable, next.width, next.height)
            if (draft.type === 'group' && startChildren) {
              const fy = next.height / start.height
              draft.children = JSON.parse(JSON.stringify(startChildren))
              const scaleEl = (c: CanvasElement, sx: number, sy: number) => {
                c.x *= sx
                c.y *= sy
                c.width *= sx
                c.height *= sy
                if (c.type === 'text') {
                  c.fontSize = Math.max(2, c.fontSize * sx)
                  scaleRunSizes(c, sx, 2)
                }
                if (c.type === 'group') for (const g of c.children) scaleEl(g, sx, sy)
                if (c.type === 'table') scaleTable(c, c.width, c.height)
              }
              for (const c of draft.children) scaleEl(c, f, fy)
            }
          },
          { transient: true },
        )
      },
      onEnd: () => {
        liveSize = null
        editor.endGesture()
      },
    })
  }

  /** double-click on a text box's bottom handle: its height follows the text again */
  const fitHeight = (e: MouseEvent) => {
    e.stopPropagation()
    const id = singleEl?.id
    if (!id) return
    editor.updateElements([id], (draft) => {
      if (draft.type === 'text') fitHeightToText(draft)
    })
  }

  /** where the border after column `i` lies (table-local px; right to left counts from the right) */
  const columnEdge = (t: TableElement, i: number) => {
    const at = t.columns.slice(0, i + 1).reduce((a, b) => a + b, 0)
    return t.rtl ? t.width - at : at
  }

  /** drag an inner column or row border of a table (in the table's own, unrotated axes) */
  const beginTrack = (t: TableElement, kind: 'column' | 'row', i: number, e: PointerEvent) => {
    e.stopPropagation()
    const start = JSON.parse(JSON.stringify(t)) as TableElement
    const from = toPagePoint(e.clientX, e.clientY)
    const rad = (-t.rotation * Math.PI) / 180
    startDrag(e, {
      onStart: () => editor.beginGesture(),
      onMove: (_dx, _dy, ev) => {
        const p = toPagePoint(ev.clientX, ev.clientY)
        const dx = p.x - from.x
        const dy = p.y - from.y
        const along =
          kind === 'column'
            ? (dx * Math.cos(rad) - dy * Math.sin(rad)) * (t.rtl ? -1 : 1)
            : dx * Math.sin(rad) + dy * Math.cos(rad)
        editor.updateElements(
          [t.id],
          (draft) => {
            if (draft.type !== 'table') return
            if (kind === 'column') resizeColumn(draft, start, i, along)
            else resizeRow(draft, start, i, along)
          },
          { transient: true },
        )
      },
      onEnd: () => editor.endGesture(),
    })
  }

  // ─────────────────────────── multi-selection scale (corners, uniform)

  const beginMultiResize = (handle: HandleId, e: PointerEvent) => {
    e.stopPropagation()
    const startBox = unionRects(placements.map(({ p }) => aabbOf(p)))
    const startEls = new Map(
      editor.selectedElements.map((el) => [el.id, JSON.parse(JSON.stringify(el)) as CanvasElement]),
    )
    const anchor = {
      x: handle.includes('w') ? startBox.x + startBox.width : startBox.x,
      y: handle.includes('n') ? startBox.y + startBox.height : startBox.y,
    }

    startDrag(e, {
      onStart: () => editor.beginGesture(),
      onMove: (_dx, _dy, ev) => {
        const pointer = toPagePoint(ev.clientX, ev.clientY)
        const fx = Math.abs(pointer.x - anchor.x) / Math.max(startBox.width, 1)
        const fy = Math.abs(pointer.y - anchor.y) / Math.max(startBox.height, 1)
        const f = Math.max(0.02, Math.max(fx, fy))
        editor.updateElements(
          [...startEls.keys()],
          (draft) => {
            const s = startEls.get(draft.id)
            if (!s) return
            const scaleEl = (d: CanvasElement, src: CanvasElement) => {
              d.width = src.width * f
              d.height = src.height * f
              if (d.type === 'text' && src.type === 'text') {
                scaleTextFrom(d, src, f, 2)
              }
              if (d.type === 'table' && src.type === 'table') {
                scaleTableFrom(d, src, d.width, d.height)
                d.fontSize = Math.max(2, src.fontSize * f)
              }
              if (d.type === 'group' && src.type === 'group') {
                d.children.forEach((c, i) => {
                  const sc = src.children[i]
                  c.x = sc.x * f
                  c.y = sc.y * f
                  scaleEl(c, sc)
                })
              }
            }
            const cx = s.x + s.width / 2
            const cy = s.y + s.height / 2
            const ncx = anchor.x + (cx - anchor.x) * f
            const ncy = anchor.y + (cy - anchor.y) * f
            scaleEl(draft, s)
            draft.x = ncx - draft.width / 2
            draft.y = ncy - draft.height / 2
          },
          { transient: true },
        )
      },
      onEnd: () => editor.endGesture(),
    })
  }

  // ─────────────────────────── rotation

  const beginRotate = (e: PointerEvent) => {
    const el = singleEl
    if (!el) return
    e.stopPropagation()
    const center = rectCenter(el)
    const startAngle = angleFrom(center, toPagePoint(e.clientX, e.clientY))
    const startRotation = el.rotation

    startDrag(e, {
      onStart: () => editor.beginGesture(),
      onMove: (_dx, _dy, ev) => {
        const p = toPagePoint(ev.clientX, ev.clientY)
        let next = normalizeDeg(startRotation + angleFrom(center, p) - startAngle)
        // Shift turns in 15° steps; without it the turn settles on a 15° stop within 3°
        const snapped = Math.round(next / 15) * 15
        if (ev.shiftKey || Math.abs(next - snapped) < 3) next = normalizeDeg(snapped)
        rotatingAngle = Math.round(next)
        editor.updateElements([el.id], { rotation: next }, { transient: true })
      },
      onEnd: () => {
        rotatingAngle = null
        editor.endGesture()
      },
    })
  }
</script>

{#snippet tableBorders(t: TableElement)}
  <!-- the inner grid lines: drag one to resize its column or row -->
  {#each t.columns.slice(0, -1) as _, i (i)}
    <div
      role="presentation"
      data-column-border={i}
      class="artboard-track-border"
      style="left:{columnEdge(t, i) * editor.zoom -
        3}px;top:0;width:6px;height:100%;cursor:col-resize"
      onpointerdown={(e) => beginTrack(t, 'column', i, e)}
    ></div>
  {/each}
  {#each t.rows.slice(0, -1) as _, i (i)}
    <div
      role="presentation"
      data-row-border={i}
      class="artboard-track-border"
      style="top:{t.rows.slice(0, i + 1).reduce((a, r) => a + r.height, 0) * editor.zoom -
        3}px;left:0;height:6px;width:100%;cursor:row-resize"
      onpointerdown={(e) => beginTrack(t, 'row', i, e)}
    ></div>
  {/each}
{/snippet}

{#snippet handles(list: HandleId[], onDown: (h: HandleId, e: PointerEvent) => void)}
  {#each list as h (h)}
    <div
      role="presentation"
      class="artboard-handle"
      style={handleStyle(h)}
      data-handle={h}
      onpointerdown={(e) => onDown(h, e)}
      ondblclick={h === 's' && singleEl?.type === 'text' ? fitHeight : undefined}
    ></div>
  {/each}
{/snippet}

{#if single && singleEl}
  {#if editor.editingTextId === single.id}
    <!-- thin frame only while editing text -->
    <div
      class="artboard-selection-frame editing"
      data-selection-id={single.id}
      style={frame(single.p, single.p.rotation)}
    ></div>
  {:else}
    {@const locked = singleEl.locked}
    <div
      class="artboard-selection-frame"
      data-selection-id={single.id}
      style={frame(single.p, single.p.rotation)}
    >
      <!-- at a preview width the layout places it: an outline, no handles -->
      {#if !locked && !preview.active}
        {#if singleEl.type === 'table' && !single.p.nested}{@render tableBorders(singleEl)}{/if}
        {@render handles(handlesFor(singleEl, single.p.nested), beginResize)}
        {#each adjustHandles as h (h.name)}
          <div
            role="presentation"
            class="artboard-adjust-handle"
            data-adjust={h.name}
            style="left:{singleEl.type === 'shape' && singleEl.flipH
              ? 100 - h.x
              : h.x}%;top:{singleEl.type === 'shape' && singleEl.flipV ? 100 - h.y : h.y}%"
            onpointerdown={(e) => beginAdjust(h.name, e)}
          ></div>
        {/each}
        {#if singleEl.type === 'line' && singleEl.connector}
          <!-- a connector has no rotate handle: its ends are dragged -->
        {:else if singleEl.type === 'line'}
          <div
            role="presentation"
            class="artboard-rotate-handle"
            data-command="canvas.selection.Rotate"
            style="right:{-ROTATE_OFFSET}px;top:50%;margin-top:-9px"
            onpointerdown={beginRotate}
            title={t('Rotate')}
          ></div>
        {:else if !single.p.nested}
          <div
            role="presentation"
            class="artboard-rotate-handle"
            data-command="canvas.selection.Rotate"
            style="left:50%;margin-left:-9px;bottom:{-ROTATE_OFFSET}px"
            onpointerdown={beginRotate}
            title={t('Rotate')}
          ></div>
        {/if}
      {/if}
      {#if rotatingAngle !== null}
        <div class="artboard-angle-badge" style="left:50%;bottom:{-ROTATE_OFFSET - 26}px">
          {rotatingAngle}°
        </div>
      {/if}
      {#if liveSize}
        <div class="artboard-size-badge" style="top:-30px">
          {Math.round(liveSize.width)} × {Math.round(liveSize.height)}
        </div>
      {/if}
      {#if locked}<div class="artboard-lock-hint">🔒</div>{/if}
    </div>
  {/if}
  {#if singleEl.type === 'line' && singleEl.connector && !single.p.nested && !singleEl.locked && !preview.active}
    {@const ends = connectorEnds(singleEl)}
    {#each [['start', ends.start] as const, ['end', ends.end] as const] as [which, at] (which)}
      <div
        role="presentation"
        class="artboard-handle artboard-connector-end"
        class:glued={!!singleEl.connector[which]}
        data-connector-end={which}
        style="left:{editor.pan.x + at.x * editor.zoom - HANDLE / 2}px;top:{editor.pan.y +
          at.y * editor.zoom -
          HANDLE / 2}px;width:{HANDLE}px;height:{HANDLE}px"
        onpointerdown={(e) => beginConnectorEnd(which, e)}
      ></div>
    {/each}
  {/if}
  {#if glueAt}
    <div
      class="artboard-glue-site"
      data-glue-site
      style="left:{editor.pan.x + glueAt.x * editor.zoom - 8}px;top:{editor.pan.y +
        glueAt.y * editor.zoom -
        8}px;width:16px;height:16px"
    ></div>
  {/if}
{:else if placements.length > 1}
  {#each placements as { id, p } (id)}
    <div class="artboard-selection-outline" style={frame(p, p.rotation)}></div>
  {/each}
  <div
    class="artboard-selection-frame multi"
    style={frame(unionRects(placements.map(({ p }) => aabbOf(p))), 0)}
  >
    {#if !preview.active}{@render handles(['nw', 'ne', 'se', 'sw'], beginMultiResize)}{/if}
  </div>
{/if}
