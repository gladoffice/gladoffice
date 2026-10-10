<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import type { CellBorder, TableElement } from '../../types'
  import { cellBoxes, cellText } from '../../utils/table'
  import TextBody from './TextBody.svelte'

  /**
   * A table (docs/spec/editors.md, Tables): each cell's fill, then its text as a text box,
   * then the borders as lines centred on the grid, so neighbouring cells share one line.
   */
  let { el }: { el: TableElement } = $props()

  const boxes = $derived(cellBoxes(el))
  const fallback = $derived<CellBorder>({ color: el.borderColor, width: el.borderWidth })
  /** a cell's four sides as lines (table-local px) */
  const lines = $derived(
    boxes.flatMap((b) => {
      const side = (s: 'top' | 'right' | 'bottom' | 'left') => b.cell.borders?.[s] ?? fallback
      return [
        { ...side('top'), x: b.x, y: b.y, w: b.w, h: 0 },
        { ...side('bottom'), x: b.x, y: b.y + b.h, w: b.w, h: 0 },
        { ...side('left'), x: b.x, y: b.y, w: 0, h: b.h },
        { ...side('right'), x: b.x + b.w, y: b.y, w: 0, h: b.h },
      ].filter((l) => l.width > 0)
    }),
  )
</script>

<div style:position="relative" style:width="100%" style:height="100%" data-table>
  {#each boxes as b (`${b.row}:${b.col}`)}
    {@const text = cellText(el, b)}
    <div
      data-cell="{b.row}:{b.col}"
      style:position="absolute"
      style:left="{b.x}px"
      style:top="{b.y}px"
      style:width="{b.w}px"
      style:height="{b.h}px"
      style:background={b.cell.fill}
    >
      <div
        style:position="absolute"
        style:left="{text.x - b.x}px"
        style:top="{text.y - b.y}px"
        style:width="{text.width}px"
        style:height="{text.height}px"
      >
        <TextBody el={text} />
      </div>
    </div>
  {/each}
  {#each lines as l, i (i)}
    <div
      style:position="absolute"
      style:left="{l.x - (l.h ? l.width / 2 : 0)}px"
      style:top="{l.y - (l.w ? l.width / 2 : 0)}px"
      style:width="{l.h ? l.width : l.w}px"
      style:height="{l.w ? l.width : l.h}px"
      style:background={l.color}
    ></div>
  {/each}
</div>
