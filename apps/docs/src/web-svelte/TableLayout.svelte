<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import type { Command } from '@tiptap/pm/state'
  import {
    addColumnAfter,
    addColumnBefore,
    addRowAfter,
    addRowBefore,
    deleteColumn,
    deleteTable,
  } from '@tiptap/pm/tables'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import {
    deleteRow,
    distributeRowsEvenly,
    selectTablePart,
    setCellAlignment,
    setCellTextDirection,
    splitTableAtSelection,
  } from '@gladoffice/docs-core/editor/table-ops'
  import { mergeCells } from '@gladoffice/docs-core/editor/merged-cells'
  import { distributeSelectedColumns } from '@gladoffice/docs-core/editor/table-sizing'
  import {
    setTableAutoFit,
    toggleRepeatHeaderRows,
  } from '@gladoffice/docs-core/editor/table-properties'
  import { TABLE_AUTO_FIT_OPTIONS } from '../renderer/table-dialog-values'
  import type { TableLayoutProps } from '../renderer/table-ribbon-props'
  import { createTableRibbonState } from '../renderer/table-ribbon-state.svelte'
  import {
    setTableRowHeight,
    setTableColumnWidth,
    type TableRibbonTarget,
  } from '../renderer/table-ribbon-actions'
  import {
    TABLE_SELECT_ITEMS,
    CELL_ALIGN_GRID,
    CELL_TEXT_DIRECTIONS,
  } from '../renderer/table-ribbon-model'
  import { pxToTwips } from '../renderer/units'
  import Icon from './TableRibbonIcon.svelte'
  import Menu from './TableRibbonMenu.svelte'
  import LengthInput from './LengthInput.svelte'
  let {
    editor,
    canEdit,
    documentKey,
    dropdown,
    setDropdown,
    sectionContentWidthPx,
    maxRowHeightTwips,
    tableGridlines,
    onToggleTableGridlines,
    onTableDialog,
    lang,
  }: TableLayoutProps & { lang: Lang } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  const ribbon = createTableRibbonState(
    () => editor,
    () => canEdit,
    () => documentKey,
    () => dropdown,
    (update) => setDropdown(update),
  )
  const mode = $derived(
    ribbon.info?.attrs.tblAutoFit === 'contents' || ribbon.info?.attrs.tblAutoFit === 'window'
      ? ribbon.info.attrs.tblAutoFit
      : 'fixed',
  )
  const modeLabel = $derived(
    TABLE_AUTO_FIT_OPTIONS.find(([key]) => key === mode)?.[1] ?? 'ribbonFixedColumnWidth',
  )
  let deleteButton = $state<HTMLButtonElement | null>(null)
  let field = $state.raw<{
    target: TableRibbonTarget | null
    height: number | null
    width: number | null
  } | null>(null)
  const dimensions = $derived(field ?? ribbon.info)
  let heightVersion = $state(0)
  let widthVersion = $state(0)
  function focusField() {
    field = {
      target: ribbon.actions.capture(),
      height: ribbon.info?.height ?? null,
      width: ribbon.info?.width ?? null,
    }
  }
  function size(which: 'height' | 'width', value: number | null) {
    if (!field) return
    const command =
      which === 'height'
        ? setTableRowHeight(value, maxRowHeightTwips)
        : setTableColumnWidth(value, sectionContentWidthPx)
    if (ribbon.actions.run(command, field.target, true, false))
      field = { ...field, target: ribbon.actions.capture(), [which]: value }
  }
  function blurField(which: 'height' | 'width') {
    field = null
    // Recreate only the blurred field so rejected drafts reset even when its value is unchanged.
    if (which === 'height') heightVersion++
    else widthVersion++
  }
  function openDialog(
    kind: Parameters<NonNullable<TableLayoutProps['onTableDialog']>>[0],
    launcher: HTMLElement,
    fromMenu = false,
  ) {
    if (!ribbon.actions.prepare(fromMenu ? ribbon.target : ribbon.actions.capture())) return
    ribbon.close()
    launcher.focus({ preventScroll: true })
    onTableDialog?.(kind, undefined, launcher)
  }
  function menuCommand(command: Command, write = true) {
    ribbon.actions.run(command, ribbon.target, write)
    ribbon.close()
  }
  const inserts = [
    ['ribbonInsertAbove', 'RowInsertAbove', addRowBefore],
    ['ribbonInsertBelow', 'RowInsertBelow', addRowAfter],
    ['ribbonInsertLeft', 'ColInsertLeft', addColumnBefore],
    ['ribbonInsertRight', 'ColInsertRight', addColumnAfter],
  ] as const
  const deletes = [
    ['ribbonDeleteColumn', 'ColDelete', deleteColumn],
    ['ribbonDeleteRow', 'RowDelete', deleteRow],
    ['ribbonDeleteTable', 'TableDelete', deleteTable],
  ] as const
</script>

<div class="table-ribbon-body">
  <div class="table-tool-group table-tool-advanced">
    <div class="table-tool-stack table-tool-stack-three">
      <Menu
        name="tableSelect"
        label={t('ribbonSelect')}
        icon="SelectCells"
        iconSize={17}
        row
        buttonClass="table-command-row table-command-row-caret"
        open={dropdown === 'tableSelect'}
        disabled={!ribbon.info}
        onToggle={() => ribbon.toggle('tableSelect', false)}
        onClose={ribbon.close}
      >
        {#each TABLE_SELECT_ITEMS as [kind, label]}<button
            disabled={!ribbon.menuNavigable}
            data-command="table-layout.select"
            data-value={kind}
            onclick={() => menuCommand(selectTablePart(kind), false)}
            ><Icon kind="SelectCells" size={17} /><span>{t(label)}</span></button
          >{/each}
      </Menu>
      <button
        class={`table-command-row table-tool-button${tableGridlines ? ' active' : ''}`}
        disabled={!ribbon.info}
        aria-pressed={tableGridlines}
        data-tip={t('ribbonViewGridlinesTip')}
        data-command="table-layout.ribbonViewGridlines"
        aria-label={t('ribbonViewGridlines')}
        onclick={() => {
          if (ribbon.actions.valid(ribbon.actions.capture(), false)) onToggleTableGridlines()
        }}><Icon kind="Gridlines" size={17} /><span>{t('ribbonViewGridlines')}</span></button
      >
      <button
        class="table-command-row"
        disabled={!ribbon.editable}
        data-command="table-layout.ribbonTableProperties"
        onclick={(event) => openDialog('properties', event.currentTarget)}
        ><Icon kind="TableProperties" size={17} /><span>{t('ribbonTableProperties')}</span></button
      >
    </div>
    <div class="ribbon-group-label">{t('ribbonTableData')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="table-tool-group">
    <div class="table-tool-row">
      <Menu
        name="tableDelete"
        label={t('ribbonTableDeleteMenu')}
        icon="TableDelete"
        open={dropdown === 'tableDelete'}
        disabled={!ribbon.editable}
        onToggle={() => ribbon.toggle('tableDelete')}
        onClose={ribbon.close}
        bind:button={deleteButton}
      >
        <button
          disabled={!ribbon.menuEnabled}
          data-command="table-layout.ribbonDeleteCells"
          onclick={() => {
            if (deleteButton) openDialog('deleteCells', deleteButton, true)
          }}><Icon kind="DeleteCells" size={17} /><span>{t('ribbonDeleteCells')}</span></button
        >
        {#each deletes as [label, icon, command]}<button
            disabled={!ribbon.menuEnabled}
            data-command={`table-layout.${label}`}
            onclick={() => menuCommand(command)}
            ><Icon kind={icon} size={17} /><span>{t(label)}</span></button
          >{/each}
      </Menu>
      <div class="table-tool-col">
        <div class="table-tool-grid table-tool-grid-four">
          {#each inserts as [label, icon, command]}<button
              disabled={!ribbon.editable}
              data-command={`table-layout.${label}`}
              onclick={() => ribbon.actions.run(command)}><Icon kind={icon} />{t(label)}</button
            >{/each}
        </div>
        <button
          class="table-command-row"
          disabled={!ribbon.editable}
          data-command="table-layout.ribbonInsertCells"
          onclick={(event) => openDialog('insertCells', event.currentTarget)}
          ><Icon kind="InsertCells" size={17} /><span>{t('ribbonInsertCells')}</span></button
        >
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupRowsCols')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="table-tool-group">
    <div class="table-tool-row">
      <button
        disabled={!ribbon.editable || !ribbon.info?.canMerge}
        data-command="table-layout.ribbonMergeCells"
        onclick={() => ribbon.actions.run(mergeCells)}
        ><Icon kind="MergeCells" />{t('ribbonMergeCells')}</button
      >
      <button
        disabled={!ribbon.editable}
        data-command="table-layout.ribbonSplitCells"
        onclick={(event) => openDialog('splitCells', event.currentTarget)}
        ><Icon kind="SplitCells" />{t('ribbonSplitCells')}</button
      >
      <button
        disabled={!ribbon.editable || !ribbon.info?.canSplit}
        data-tip={t('ribbonSplitTableTip')}
        data-command="table-layout.ribbonSplitTable"
        aria-label={t('ribbonSplitTable')}
        onclick={() => ribbon.actions.run(splitTableAtSelection())}
        ><Icon kind="SplitTable" size={18} />{t('ribbonSplitTable')}</button
      >
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupMerge')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="table-tool-group">
    <div class="table-tool-row">
      <div class="table-size-inputs">
        <label
          >{t('ribbonRowHeight')}{#key heightVersion}<LengthInput
              value={dimensions?.height ?? null}
              min={0}
              max={maxRowHeightTwips}
              allowEmpty
              disabled={!ribbon.editable}
              placeholder={t('ribbonAuto')}
              ariaLabel={t('ribbonRowHeight')}
              command="table-layout.ribbonRowHeight"
              onFocus={focusField}
              onBlur={() => blurField('height')}
              onCommit={(value) => size('height', value)}
              onEnter={() => (document.activeElement as HTMLElement)?.blur()}
            />{/key}</label
        >
        <label
          >{t('ribbonColumnWidth')}{#key widthVersion}<LengthInput
              value={dimensions?.width ?? null}
              min={0}
              max={pxToTwips(sectionContentWidthPx)}
              disabled={!ribbon.editable}
              placeholder={t('ribbonAuto')}
              ariaLabel={t('ribbonColumnWidth')}
              command="table-layout.ribbonColumnWidth"
              onFocus={focusField}
              onBlur={() => blurField('width')}
              onCommit={(value) => size('width', value)}
              onEnter={() => (document.activeElement as HTMLElement)?.blur()}
            />{/key}</label
        >
      </div>
      <Menu
        name="tableAutoFit"
        label={t('ribbonAutoFit')}
        small={t(modeLabel)}
        icon="AutoFit"
        iconSize={18}
        buttonClass="table-command-button table-autofit-button"
        open={dropdown === 'tableAutoFit'}
        disabled={!ribbon.editable}
        onToggle={() => ribbon.toggle('tableAutoFit')}
        onClose={ribbon.close}
      >
        {#each TABLE_AUTO_FIT_OPTIONS as [value, label]}<button
            aria-pressed={mode === value}
            data-command="table-layout.autofit"
            data-value={value}
            class:active={mode === value}
            disabled={!ribbon.menuEnabled}
            onclick={() => menuCommand(setTableAutoFit(value, sectionContentWidthPx))}
            ><Icon kind="AutoFit" size={17} /><span>{t(label)}</span><span
              class="table-menu-state"
              aria-hidden="true"
            ></span></button
          >{/each}
      </Menu>
      <div class="table-tool-col">
        <button
          class="table-command-row"
          disabled={!ribbon.editable}
          data-command="table-layout.ribbonDistributeRows"
          onclick={() =>
            ribbon.actions.run((_state, _dispatch, view) => !!view && distributeRowsEvenly(view))}
          ><Icon kind="DistributeRows" size={17} /><span>{t('ribbonDistributeRows')}</span></button
        >
        <button
          class="table-command-row"
          disabled={!ribbon.editable}
          data-command="table-layout.ribbonDistributeColumns"
          onclick={() => ribbon.actions.run(distributeSelectedColumns(sectionContentWidthPx))}
          ><Icon kind="DistributeColumns" size={17} /><span>{t('ribbonDistributeColumns')}</span
          ></button
        >
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupCellSize')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="table-tool-group">
    <div class="table-tool-row">
      <div class="cell-align-grid" role="group" aria-label={t('ribbonCellAlignment')}>
        {#each CELL_ALIGN_GRID as [v, h, label]}<button
            aria-pressed={(ribbon.info?.cell.vAlign ?? 'top') === v &&
              (ribbon.info?.align ?? 'left') === h}
            class:active={(ribbon.info?.cell.vAlign ?? 'top') === v &&
              (ribbon.info?.align ?? 'left') === h}
            disabled={!ribbon.editable}
            data-tip={t(label)}
            aria-label={t(label)}
            onclick={() =>
              ribbon.actions.run(setCellAlignment(v, h, editor.storage.listNumbering?.styles))}
            ><Icon kind="CellAlign" {v} {h} size={16} /></button
          >{/each}
      </div>
      <div class="table-tool-col">
        <Menu
          name="cellTextDirection"
          label={t('ribbonTextDirection')}
          icon="TextDirection"
          iconSize={17}
          row
          buttonClass="table-command-row table-command-row-caret"
          open={dropdown === 'cellTextDirection'}
          disabled={!ribbon.editable}
          onToggle={() => ribbon.toggle('cellTextDirection')}
          onClose={ribbon.close}
        >
          {#each CELL_TEXT_DIRECTIONS as [direction, label]}<button
              aria-pressed={(ribbon.info?.cell.textDirection ?? 'lrTb') === direction}
              class:active={(ribbon.info?.cell.textDirection ?? 'lrTb') === direction}
              disabled={!ribbon.menuEnabled}
              onclick={() => menuCommand(setCellTextDirection(direction))}
              ><Icon kind="TextDirection" size={17} /><span>{t(label)}</span></button
            >{/each}
        </Menu>
        <button
          class="table-command-row"
          disabled={!ribbon.editable}
          data-command="table-layout.ribbonCellMarginsCmd"
          onclick={(event) => openDialog('cellMargins', event.currentTarget)}
          ><Icon kind="CellMargins" size={17} /><span>{t('ribbonCellMarginsCmd')}</span></button
        >
      </div>
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupAlignment')}</div>
  </div>
  <div class="ribbon-sep"></div>
  <div class="table-tool-group">
    <div class="table-tool-row">
      <button
        class={`table-tool-button${ribbon.info?.header.active ? ' active' : ''}`}
        disabled={!ribbon.editable || !ribbon.info?.header.enabled}
        aria-pressed={ribbon.info?.header.active ?? false}
        data-command="table-layout.ribbonRepeatHeaderRows"
        onclick={() => ribbon.actions.run(toggleRepeatHeaderRows())}
        ><Icon kind="RepeatHeader" size={17} />{t('ribbonRepeatHeaderRows')}</button
      >
    </div>
    <div class="ribbon-group-label">{t('ribbonGroupData')}</div>
  </div>
</div>
