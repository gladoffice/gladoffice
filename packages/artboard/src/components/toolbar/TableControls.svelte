<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import {
    AlignVerticalJustifyCenter,
    AlignVerticalJustifyEnd,
    AlignVerticalJustifyStart,
    BetweenHorizontalEnd,
    BetweenHorizontalStart,
    BetweenVerticalEnd,
    BetweenVerticalStart,
    Grid3x3,
    SquareDashed,
    TableCellsMerge,
    TableCellsSplit,
    Columns3,
    Rows3,
  } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { CanvasElement, TableCell, TableElement } from '../../types'
  import { t } from '../../i18n'
  import {
    deleteColumn,
    deleteRow,
    insertColumn,
    insertRow,
    mergeCells,
    spanOwner,
    splitCell,
  } from '../../utils/table'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'

  /**
   * Table commands (docs/spec/editors.md, Tables) on the cell picked by a click or being
   * edited: rows and columns, merge and split, the cell's fill, borders and vertical
   * alignment. The cell's text uses the text controls while it is edited.
   */
  let { table }: { table: TableElement } = $props()

  const at = $derived(
    editor.tableCell?.tableId === table.id
      ? spanOwner(table, editor.tableCell.row, editor.tableCell.col)
      : { row: 0, col: 0 },
  )
  const cell = $derived(table.rows[at.row]?.cells[at.col])
  const merged = $derived(((cell?.colSpan ?? 1) > 1 || (cell?.rowSpan ?? 1) > 1) as boolean)
  const VALIGN = {
    top: AlignVerticalJustifyStart,
    middle: AlignVerticalJustifyCenter,
    bottom: AlignVerticalJustifyEnd,
  }
  const VALIGN_ORDER = ['top', 'middle', 'bottom'] as const
  const valign = $derived(cell?.verticalAlign ?? 'top')

  /** change the table and keep the picked cell inside it */
  const change = (fn: (t: TableElement) => void) =>
    editor.updateElements([table.id], (el: CanvasElement) => {
      if (el.type !== 'table') return
      fn(el)
      const row = Math.min(at.row, el.rows.length - 1)
      const col = Math.min(at.col, el.columns.length - 1)
      editor.tableCell = { tableId: el.id, ...spanOwner(el, row, col) }
    })
  const changeCell = (fn: (c: TableCell) => void) =>
    change((t) => {
      const c = t.rows[at.row]?.cells[at.col]
      if (c) fn(c)
    })
  const allBorders = (width: number) =>
    change((t) => {
      t.borderWidth = width
      for (const r of t.rows) for (const c of r.cells) delete c.borders
    })
</script>

<IconBtn label={t('Insert row above')} onclick={() => change((t) => insertRow(t, at.row, 'above'))}>
  <Icon icon={BetweenHorizontalStart} size={15} />
</IconBtn>
<IconBtn label={t('Insert row below')} onclick={() => change((t) => insertRow(t, at.row, 'below'))}>
  <Icon icon={BetweenHorizontalEnd} size={15} />
</IconBtn>
<IconBtn
  label={t('Insert column left')}
  onclick={() => change((t) => insertColumn(t, at.col, 'left'))}
>
  <Icon icon={BetweenVerticalStart} size={15} />
</IconBtn>
<IconBtn
  label={t('Insert column right')}
  onclick={() => change((t) => insertColumn(t, at.col, 'right'))}
>
  <Icon icon={BetweenVerticalEnd} size={15} />
</IconBtn>
<IconBtn
  label={t('Delete row')}
  disabled={table.rows.length <= 1}
  onclick={() => change((t) => deleteRow(t, at.row))}
>
  <Icon icon={Rows3} size={15} />
</IconBtn>
<IconBtn
  label={t('Delete column')}
  disabled={table.columns.length <= 1}
  onclick={() => change((t) => deleteColumn(t, at.col))}
>
  <Icon icon={Columns3} size={15} />
</IconBtn>
<ToolbarDivider />
<IconBtn
  label={t('Merge with the cell to the right')}
  onclick={() => change((t) => mergeCells(t, at.row, at.col, 'right'))}
>
  <Icon icon={TableCellsMerge} size={15} />
</IconBtn>
<IconBtn
  label={t('Merge with the cell below')}
  onclick={() => change((t) => mergeCells(t, at.row, at.col, 'down'))}
>
  <Icon icon={TableCellsMerge} size={15} class="rotate-90" />
</IconBtn>
<IconBtn
  label={t('Split cell')}
  disabled={!merged}
  onclick={() => change((t) => splitCell(t, at.row, at.col))}
>
  <Icon icon={TableCellsSplit} size={15} />
</IconBtn>
<ToolbarDivider />
<ColorPickerPopover
  label="Cell fill"
  value={cell?.fill ?? 'transparent'}
  onChange={(fill) => {
    if (typeof fill === 'string') changeCell((c) => (c.fill = fill))
  }}
/>
<IconBtn
  label="{t('Vertical align')}: {t(valign)} {t('(click to cycle)')}"
  onclick={() =>
    changeCell((c) => {
      c.verticalAlign = VALIGN_ORDER[(VALIGN_ORDER.indexOf(valign) + 1) % VALIGN_ORDER.length]
    })}
>
  <Icon icon={VALIGN[valign]} size={15} />
</IconBtn>
<ToolbarDivider />
<IconBtn label={t('All borders')} onclick={() => allBorders(Math.max(1, table.borderWidth))}>
  <Icon icon={Grid3x3} size={15} />
</IconBtn>
<IconBtn label={t('No borders')} onclick={() => allBorders(0)}>
  <Icon icon={SquareDashed} size={15} />
</IconBtn>
<ColorPickerPopover
  label="Border color"
  value={table.borderColor}
  onChange={(fill) => {
    if (typeof fill === 'string') change((t) => (t.borderColor = fill))
  }}
/>
<NumberField
  value={table.borderWidth}
  min={0}
  max={20}
  width={28}
  suffix="px"
  onCommit={(v) => change((t) => (t.borderWidth = v))}
/>
