<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { Command } from '@tiptap/pm/state'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { updateSelectedTableAttrs } from '@gladoffice/docs-core/editor/table-properties'
  import { setSelectedColumnWidth } from '@gladoffice/docs-core/editor/table-sizing'
  import {
    moveCaretInTable,
    setCellProps,
    setRowProps,
  } from '@gladoffice/docs-core/editor/table-ops'
  import {
    applyTableValue,
    rowPatchFor,
    selectionOf,
    tableValueOf,
    TABLE_AUTO_FIT_OPTIONS,
    TABS,
    TAB_LABELS,
    TWIPS_PER_CM,
    PX_PER_CM,
    type TablePropertiesDialogProps,
    type TableGroup,
    type TableValue,
    type RowValue,
    type CellValue,
  } from '../renderer/table-dialog-values'
  import { createTableDialogSession } from '../renderer/table-dialog-session'
  import { isComposing } from '@gladoffice/ui/composing'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import { tabList } from '@gladoffice/ui/tab-keys'
  import Dialog from './Dialog.svelte'
  import LengthInput from './LengthInput.svelte'

  let {
    editor,
    sectionContentWidthPx,
    initialTab = 'table',
    onClose,
    canEdit = true,
    documentKey,
    returnFocus,
    lang,
  }: TablePropertiesDialogProps & { lang: Lang } = $props()
  const source = untrack(() => editor)
  const focusTarget = untrack(() => {
    if (returnFocus) return returnFocus
    const active = source.view.dom.ownerDocument.activeElement as HTMLElement | null
    return active && active !== source.view.dom.ownerDocument.body ? active : source.view.dom
  })
  let tab = $state(untrack(() => initialTab))
  let tableValue = $state(untrack(() => tableValueOf(source.getAttributes('docTable'))))
  let tableTouched = $state(new Set<TableGroup>())
  let sel = $state(untrack(() => selectionOf(source, sectionContentWidthPx)))
  let row = $state<RowValue | null>(untrack(() => sel?.row ?? null))
  let rowTouched = $state(new Set<keyof RowValue>())
  let columnWidthCm = $state(untrack(() => sel?.columnWidthCm ?? 0))
  let columnTouched = $state(false)
  let cell = $state<CellValue | null>(untrack(() => sel?.cell ?? null))
  let cellTouched = $state(new Set<keyof CellValue>())
  let altTitle = $state(untrack(() => String(source.getAttributes('docTable').tblCaption ?? '')))
  let altDescription = $state(
    untrack(() => String(source.getAttributes('docTable').tblDescription ?? '')),
  )
  let altTouched = $state(false)
  let allowed = $state(false)
  let navigable = $state(false)
  let closed = false
  let session: ReturnType<typeof createTableDialogSession> | undefined
  const t = (key: StringKey, values?: Record<string, string | number>) =>
    translate(lang, key, values)
  const margins = [
    ['marginTopCm', 'ribbonMarginTop'],
    ['marginBottomCm', 'ribbonMarginBottom'],
    ['marginLeftCm', 'ribbonMarginLeft'],
    ['marginRightCm', 'ribbonMarginRight'],
  ] as const
  const aligns = [
    ['left', 'appAlignLeft'],
    ['center', 'appAlignCenter'],
    ['right', 'appAlignRight'],
  ] as const
  const wraps = [
    ['none', 'appWrapInline'],
    ['left', 'appWrapSquareLeft'],
    ['right', 'appWrapSquareRight'],
  ] as const
  const verticalAligns = [
    ['top', 'ribbonAlignTop'],
    ['center', 'ribbonAlignMiddle'],
    ['bottom', 'ribbonAlignBottom'],
  ] as const
  onMount(() => {
    session = createTableDialogSession(
      source,
      () => editor,
      () => {
        allowed = session?.canEdit() ?? false
        navigable = session?.canNavigate() ?? false
      },
      { canEdit: () => canEdit, documentKey: () => documentKey },
    )
    allowed = session.canEdit()
    navigable = session.canNavigate()
    return () => session?.dispose()
  })
  $effect(() => {
    void editor
    void canEdit
    void documentKey
    allowed = session?.canEdit() ?? false
    navigable = session?.canNavigate() ?? false
  })
  function close() {
    if (closed) return
    closed = true
    session?.dispose()
    onClose()
  }
  function updateTable(group: TableGroup, patch: Partial<TableValue>) {
    tableValue = { ...tableValue, ...patch }
    tableTouched = new Set(tableTouched).add(group)
  }
  function updateRow(patch: Partial<RowValue>) {
    if (!row) return
    row = { ...row, ...patch }
    rowTouched = new Set([...rowTouched, ...(Object.keys(patch) as (keyof RowValue)[])])
  }
  function updateCell(patch: Partial<CellValue>) {
    if (!cell) return
    cell = { ...cell, ...patch }
    cellTouched = new Set([...cellTouched, ...(Object.keys(patch) as (keyof CellValue)[])])
  }
  function run(command: Command) {
    command(source.state, source.view.dispatch)
  }
  function commitRow() {
    if (!row || rowTouched.size === 0) return
    const patch = rowPatchFor(row, rowTouched, sel?.top === 0)
    if (Object.keys(patch).length) run(setRowProps(patch))
    rowTouched = new Set()
  }
  function commitColumn() {
    if (!columnTouched || !(columnWidthCm > 0)) return
    run(setSelectedColumnWidth(Math.round(columnWidthCm * PX_PER_CM), sectionContentWidthPx))
    columnTouched = false
  }
  function commitCell() {
    if (!cell || cellTouched.size === 0) return
    if (cellTouched.has('widthCm') && cell.widthCm > 0)
      run(setSelectedColumnWidth(Math.round(cell.widthCm * PX_PER_CM), sectionContentWidthPx))
    const patch: Record<string, unknown> = {}
    if (cellTouched.has('vAlign')) patch.vAlign = cell.vAlign === 'top' ? null : cell.vAlign
    if (cellTouched.has('wrap')) patch.noWrap = cell.wrap ? null : true
    if (cellTouched.has('sameMargins') || margins.some(([key]) => cellTouched.has(key))) {
      const twips = (cm: number) => Math.max(0, Math.round(cm * TWIPS_PER_CM))
      patch.cellMar = cell.sameMargins
        ? null
        : {
            top: twips(cell.marginTopCm),
            right: twips(cell.marginRightCm),
            bottom: twips(cell.marginBottomCm),
            left: twips(cell.marginLeftCm),
          }
    }
    if (Object.keys(patch).length) run(setCellProps(patch))
    cellTouched = new Set()
  }
  function commitAlt() {
    if (!altTouched) return
    run(
      updateSelectedTableAttrs({
        tblCaption: altTitle.trim() || null,
        tblDescription: altDescription.trim() || null,
        tblAltEdited: true,
      }),
    )
    altTouched = false
  }
  function step(dRow: number, dCol: number) {
    const write = session?.canEdit() ?? false
    if (
      closed ||
      !session?.apply(() => {
        if (write) {
          commitRow()
          commitColumn()
          commitCell()
        }
        run(moveCaretInTable(dRow, dCol))
      }, write)
    )
      return
    rowTouched = new Set()
    columnTouched = false
    cellTouched = new Set()
    sel = selectionOf(source, sectionContentWidthPx)
    row = sel?.row ?? null
    columnWidthCm = sel?.columnWidthCm ?? 0
    cell = sel?.cell ?? null
  }
  function submit() {
    if (
      closed ||
      !session?.apply(() => {
        applyTableValue(source, tableValue, tableTouched, sectionContentWidthPx)
        commitRow()
        commitColumn()
        commitCell()
        commitAlt()
      })
    )
      return
    close()
  }
  const rangeLabel = (a: number, b: number, one: StringKey, many: StringKey) =>
    b - a > 1 ? t(many, { a: a + 1, b }) : t(one, { n: a + 1 })
</script>

{#snippet cmInput(
  value: number,
  label: StringKey,
  update: (value: number) => void,
  disabled = false,
  min = 0,
)}
  <label
    >{t(label)}<span
      ><LengthInput
        value={Math.round(value * TWIPS_PER_CM)}
        min={min * TWIPS_PER_CM}
        max={50 * TWIPS_PER_CM}
        {disabled}
        ariaLabel={t(label)}
        live
        onCommit={(twips) => update((twips ?? 0) / TWIPS_PER_CM)}
        onEnter={submit}
      /></span
    ></label
  >
{/snippet}

<Dialog
  {lang}
  label={t('ribbonTableProperties')}
  class="gs-form table-properties-dialog"
  onClose={close}
  returnFocus={focusTarget}
>
  <div class="dlg-tabs" role="tablist" aria-label={t('ribbonTableProperties')} {@attach tabList}>
    {#each TABS as key (key)}
      <button
        type="button"
        role="tab"
        aria-selected={tab === key}
        class:active={tab === key}
        onclick={() => {
          tab = key
        }}>{t(TAB_LABELS[key])}</button
      >
    {/each}
  </div>
  {#if tab === 'table'}
    <section class="table-properties-card">
      <h3>{t('ribbonAutoFit')}</h3>
      <div class="table-properties-segments">
        {#each TABLE_AUTO_FIT_OPTIONS as [mode, label] (mode)}
          <label class="table-properties-segment"
            ><input
              type="radio"
              name="table-autofit"
              checked={tableValue.autoFit === mode}
              onchange={() => updateTable('autoFit', { autoFit: mode })}
            /><span>{t(label)}</span></label
          >
        {/each}
      </div>
    </section>
    <section class="table-properties-card">
      <h3>{t('ribbonGroupTableAlign')}</h3>
      <div class="table-properties-segments">
        {#each aligns as [mode, label] (mode)}
          <label class="table-properties-segment"
            ><input
              type="radio"
              name="table-align"
              checked={tableValue.align === mode}
              onchange={() => updateTable('align', { align: mode })}
            /><span>{t(label)}</span></label
          >
        {/each}
      </div>
      <label class="table-dialog-check"
        ><input
          type="checkbox"
          checked={tableValue.rightToLeft}
          onchange={(event) =>
            updateTable('rightToLeft', { rightToLeft: event.currentTarget.checked })}
        />{t('ribbonTableRightToLeft')}</label
      >
    </section>
    <section class="table-properties-card">
      <h3>{t('ribbonWrapText')}</h3>
      <div class="table-properties-segments">
        {#each wraps as [mode, label] (mode)}
          <label class="table-properties-segment"
            ><input
              type="radio"
              name="table-wrap"
              checked={tableValue.wrap === mode}
              onchange={() => updateTable('wrap', { wrap: mode })}
            /><span>{t(label)}</span></label
          >
        {/each}
      </div>
      {#if tableValue.wrap !== 'none'}
        <div class="table-properties-grid">
          {@render cmInput(
            tableValue.positionXCm,
            'ribbonHorizontalPosition',
            (n) => updateTable('wrap', { positionXCm: n }),
            false,
            -50,
          )}
          {@render cmInput(
            tableValue.positionYCm,
            'ribbonVerticalPosition',
            (n) => updateTable('wrap', { positionYCm: n }),
            false,
            -50,
          )}
          {@render cmInput(tableValue.distanceCm, 'ribbonDistanceFromText', (n) =>
            updateTable('wrap', { distanceCm: n }),
          )}
        </div>
      {/if}
    </section>
    <section class="table-properties-card">
      <h3>{t('ribbonCellMargins')}</h3>
      <div class="table-properties-grid">
        {#each margins as [key, label] (key)}
          {@render cmInput(tableValue[key], label, (n) => updateTable('margins', { [key]: n }))}
        {/each}
      </div>
    </section>
  {:else if tab === 'row' && sel && row}
    <section class="table-properties-card">
      <h3>{rangeLabel(sel.top, sel.bottom, 'ribbonRowN', 'ribbonRowsRange')}</h3>
      <div class="table-properties-inline">
        <label class="table-dialog-check"
          ><input
            type="checkbox"
            checked={row.specifyHeight}
            onchange={(event) => updateRow({ specifyHeight: event.currentTarget.checked })}
          />{t('ribbonRowSpecifyHeight')}</label
        >
        {@render cmInput(
          row.heightCm,
          'ribbonRowHeight',
          (n) => updateRow({ heightCm: n, specifyHeight: true }),
          !row.specifyHeight,
        )}
        <div class="select-field">
          {t('ribbonRowHeightIs')}<Select
            label={t('ribbonRowHeightIs')}
            value={row.rule}
            disabled={!row.specifyHeight}
            options={[
              { value: 'atLeast', label: t('ribbonHeightAtLeast') },
              { value: 'exact', label: t('ribbonHeightExactly') },
            ]}
            onchange={(event) => updateRow({ rule: event.currentTarget.value as RowValue['rule'] })}
          />
        </div>
      </div>
      <label class="table-dialog-check"
        ><input
          type="checkbox"
          checked={row.allowBreak}
          onchange={(event) => updateRow({ allowBreak: event.currentTarget.checked })}
        />{t('ribbonAllowRowBreak')}</label
      >
      <label class="table-dialog-check" class:disabled={sel.top !== 0}
        ><input
          type="checkbox"
          disabled={sel.top !== 0}
          checked={row.repeatHeader}
          onchange={(event) => updateRow({ repeatHeader: event.currentTarget.checked })}
        />{t('ribbonRepeatHeaderRows')}</label
      >
      <div class="table-properties-nav">
        <button type="button" disabled={!navigable || sel.top === 0} onclick={() => step(-1, 0)}
          >{t('ribbonPreviousRow')}</button
        >
        <button
          type="button"
          disabled={!navigable || sel.bottom >= sel.rows}
          onclick={() => step(1, 0)}>{t('ribbonNextRow')}</button
        >
      </div>
    </section>
  {:else if tab === 'column' && sel}
    <section class="table-properties-card">
      <h3>{rangeLabel(sel.left, sel.right, 'ribbonColumnN', 'ribbonColumnsRange')}</h3>
      <div class="table-properties-grid">
        {@render cmInput(columnWidthCm, 'ribbonPreferredWidth', (n) => {
          columnWidthCm = n
          columnTouched = true
        })}
      </div>
      <div class="table-properties-nav">
        <button type="button" disabled={!navigable || sel.left === 0} onclick={() => step(0, -1)}
          >{t('ribbonPreviousColumn')}</button
        >
        <button
          type="button"
          disabled={!navigable || sel.right >= sel.cols}
          onclick={() => step(0, 1)}>{t('ribbonNextColumn')}</button
        >
      </div>
    </section>
  {:else if tab === 'cell' && sel && cell}
    <section class="table-properties-card">
      <h3>{t('ribbonGroupCellSize')}</h3>
      <div class="table-properties-grid">
        {@render cmInput(cell.widthCm, 'ribbonPreferredWidth', (n) => updateCell({ widthCm: n }))}
      </div>
    </section>
    <section class="table-properties-card">
      <h3>{t('ribbonCellVAlign')}</h3>
      <div class="table-properties-segments">
        {#each verticalAligns as [mode, label] (mode)}
          <label class="table-properties-segment"
            ><input
              type="radio"
              name="cell-valign"
              checked={cell.vAlign === mode}
              onchange={() => updateCell({ vAlign: mode })}
            /><span>{t(label)}</span></label
          >
        {/each}
      </div>
    </section>
    <section class="table-properties-card">
      <h3>{t('ribbonCellMargins')}</h3>
      <label class="table-dialog-check"
        ><input
          type="checkbox"
          checked={cell.sameMargins}
          onchange={(event) => updateCell({ sameMargins: event.currentTarget.checked })}
        />{t('ribbonSameAsTable')}</label
      >
      <div class="table-properties-grid">
        {#each margins as [key, label] (key)}
          {@render cmInput(
            cell[key],
            label,
            (n) => updateCell({ [key]: n, sameMargins: false }),
            cell.sameMargins,
          )}
        {/each}
      </div>
      <label class="table-dialog-check"
        ><input
          type="checkbox"
          checked={cell.wrap}
          onchange={(event) => updateCell({ wrap: event.currentTarget.checked })}
        />{t('ribbonCellWrapText')}</label
      >
    </section>
  {:else if tab === 'alt'}
    <section class="table-properties-card table-alt-text">
      <label
        >{t('ribbonAltTitle')}<input
          type="text"
          value={altTitle}
          oninput={(event) => {
            altTitle = event.currentTarget.value
            altTouched = true
          }}
          onkeydown={(event) => {
            if (event.key === 'Enter' && !isComposing(event)) {
              event.preventDefault()
              submit()
            }
          }}
        /></label
      >
      <label
        >{t('ribbonAltDescription')}<textarea
          rows={4}
          value={altDescription}
          oninput={(event) => {
            altDescription = event.currentTarget.value
            altTouched = true
          }}></textarea></label
      >
      <p class="modal-desc">{t('ribbonAltTextHint')}</p>
    </section>
  {/if}
  <div class="gladoffice-dialog-actions">
    <button type="button" onclick={close}>{t('ribbonCancel')}</button>
    <button type="button" class="gladoffice-dialog-primary" disabled={!allowed} onclick={submit}
      >{t('ribbonOk')}</button
    >
  </div>
</Dialog>
