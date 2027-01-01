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
    ChartPie,
    Grid3x3,
    SquareDashed,
    TableCellsMerge,
    TableCellsSplit,
    Columns3,
    Rows3,
  } from 'lucide'
  import type { TableCell, TableElement } from '../../types'
  import { t } from '../../i18n'
  import { VALIGN_LABEL } from './shared'
  import {
    deleteColumn,
    deleteRow,
    insertColumnBeside,
    insertRow,
    mergeCells,
    mergeWithRight,
    splitCell,
  } from '../../utils/table'
  import { changeCell as changeCellAt, changeTable, pickedCell } from '../canvas/tableCommands'
  import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import LazyPart from '../LazyPart.svelte'
  import { lazyParts } from '../lazy-parts'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import ToolbarDivider from '../ui/ToolbarDivider.svelte'
  import TableStylePopover from './TableStylePopover.svelte'

  /**
   * Table commands (docs/spec/editors.md, Tables) on the cell picked by a click or being
   * edited: rows and columns, merge and split, the cell's fill, borders and vertical
   * alignment. The cell's text uses the text controls while it is edited.
   */
  let { table }: { table: TableElement } = $props()

  const at = $derived(pickedCell(table))
  const cell = $derived(table.rows[at.row]?.cells[at.col])
  const merged = $derived(((cell?.colSpan ?? 1) > 1 || (cell?.rowSpan ?? 1) > 1) as boolean)
  const VALIGN = {
    top: AlignVerticalJustifyStart,
    middle: AlignVerticalJustifyCenter,
    bottom: AlignVerticalJustifyEnd,
  }
  const VALIGN_ORDER = ['top', 'middle', 'bottom'] as const
  const valign = $derived(cell?.verticalAlign ?? 'top')

  const change = (fn: (t: TableElement) => void) => changeTable(table, at, fn)
  const changeCell = (fn: (c: TableCell) => void) => changeCellAt(table, at, fn)
  const allBorders = (width: number) =>
    change((t) => {
      t.borderWidth = width
      for (const r of t.rows) for (const c of r.cells) delete c.borders
    })
</script>

<TableStylePopover {table} {change} />
<Popover width={300}>
  {#snippet trigger(open)}
    <IconBtn
      label={t('Make an infographic')}
      data-command="toolbar.table.Make an infographic"
      active={open}
    >
      <Icon icon={ChartPie} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children(close)}
    <LazyPart part={lazyParts.infographics} id={table.id} onPick={close} />
  {/snippet}
</Popover>
<ToolbarDivider />
<IconBtn
  label={t('Insert row above')}
  data-command="toolbar.table.Insert row above"
  onclick={() => change((t) => insertRow(t, at.row, 'above'))}
>
  <Icon icon={BetweenHorizontalStart} size={15} />
</IconBtn>
<IconBtn
  label={t('Insert row below')}
  data-command="toolbar.table.Insert row below"
  onclick={() => change((t) => insertRow(t, at.row, 'below'))}
>
  <Icon icon={BetweenHorizontalEnd} size={15} />
</IconBtn>
<IconBtn
  label={t('Insert column left')}
  data-command="toolbar.table.Insert column left"
  onclick={() => change((t) => insertColumnBeside(t, at.row, at.col, 'left'))}
>
  <Icon icon={BetweenVerticalStart} size={15} />
</IconBtn>
<IconBtn
  label={t('Insert column right')}
  data-command="toolbar.table.Insert column right"
  onclick={() => change((t) => insertColumnBeside(t, at.row, at.col, 'right'))}
>
  <Icon icon={BetweenVerticalEnd} size={15} />
</IconBtn>
<IconBtn
  label={t('Delete row')}
  data-command="toolbar.table.Delete row"
  disabled={table.rows.length <= 1}
  onclick={() => change((t) => deleteRow(t, at.row))}
>
  <Icon icon={Rows3} size={15} />
</IconBtn>
<IconBtn
  label={t('Delete column')}
  data-command="toolbar.table.Delete column"
  disabled={table.columns.length <= 1}
  onclick={() => change((t) => deleteColumn(t, at.col))}
>
  <Icon icon={Columns3} size={15} />
</IconBtn>
<ToolbarDivider />
<IconBtn
  label={t('Merge with the cell to the right')}
  data-command="toolbar.table.Merge with the cell to the right"
  onclick={() => change((t) => mergeWithRight(t, at.row, at.col))}
>
  <Icon icon={TableCellsMerge} size={15} />
</IconBtn>
<IconBtn
  label={t('Merge with the cell below')}
  data-command="toolbar.table.Merge with the cell below"
  onclick={() => change((t) => mergeCells(t, at.row, at.col, 'down'))}
>
  <Icon icon={TableCellsMerge} size={15} class="merge-down" />
</IconBtn>
<IconBtn
  label={t('Split cell')}
  data-command="toolbar.table.Split cell"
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
  label={t(VALIGN_LABEL[valign])}
  data-command="toolbar.table.Vertical alignment"
  onclick={() =>
    changeCell((c) => {
      c.verticalAlign = VALIGN_ORDER[(VALIGN_ORDER.indexOf(valign) + 1) % VALIGN_ORDER.length]
    })}
>
  <Icon icon={VALIGN[valign]} size={15} />
</IconBtn>
<ToolbarDivider />
<IconBtn
  label={t('All borders')}
  data-command="toolbar.table.All borders"
  onclick={() => allBorders(Math.max(1, table.borderWidth))}
>
  <Icon icon={Grid3x3} size={15} />
</IconBtn>
<IconBtn
  label={t('No borders')}
  data-command="toolbar.table.No borders"
  onclick={() => allBorders(0)}
>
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
  ariaLabel={t('Line weight')}
  value={table.borderWidth}
  min={0}
  max={20}
  width={28}
  onCommit={(v) => change((t) => (t.borderWidth = v))}
/>

<style>
  /* the Merge-right icon turned to point down; Icon renders the svg, so the rule is global */
  :global(.gladoffice-artboard .merge-down) {
    rotate: 90deg;
  }
</style>
