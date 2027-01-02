<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- The native OOXML pivot table dialog: creates (or edits) a real PivotTable part
     through the same path the AI uses. Rows and columns are ordered field lists
     (outer first) with grouping and label filters; values carry an aggregate,
     "show values as", an optional value filter, or a calculated formula. -->
<script lang="ts">
  import { Tools } from '@univerjs/core'
  import type {
    OoXmlPivotConfig,
    PivotEditSeed,
    PivotGroupingOption,
    PivotLabelFilterOption,
    PivotShowDataAsOption,
    PivotValueFilterOption,
    PivotValueSpec,
  } from '../../renderer/dialog-models'
  import { getChrome } from '../context'
  import Dropdown from '@gladoffice/ui/svelte/Dropdown.svelte'
  import type { SheetsKey } from '../i18n'
  import Dialog from './Dialog.svelte'

  let { seed }: { seed?: PivotEditSeed | undefined } = $props()

  const AGG_LABELS: readonly (readonly [PivotValueSpec['agg'], SheetsKey])[] = [
    ['sum', 'dlgPivotAggSum'],
    ['count', 'dlgPivotAggCount'],
    ['average', 'dlgPivotAggAverage'],
    ['max', 'dlgPivotAggMax'],
    ['min', 'dlgPivotAggMin'],
  ]
  /// "Show values as"; '' is normal (no showDataAs).
  const SHOW_DATA_AS: readonly (readonly [PivotShowDataAsOption | '', SheetsKey])[] = [
    ['', 'dlgPivotShowAsNormal'],
    ['percentOfTotal', 'dlgPivotShowAsPctTotal'],
    ['percentOfRow', 'dlgPivotShowAsPctRow'],
    ['percentOfCol', 'dlgPivotShowAsPctCol'],
  ]

  const chrome = getChrome()
  const t = $derived(chrome.t)
  // svelte-ignore state_referenced_locally
  const editing = seed !== undefined
  // svelte-ignore state_referenced_locally
  const sourceRange = seed?.sourceRange ?? chrome.actions.sourceRange()
  // svelte-ignore state_referenced_locally
  const fields = seed?.fields ?? chrome.actions.pivotFields(sourceRange)
  // svelte-ignore state_referenced_locally
  const initial = seed?.initial
  const axes = $state({
    row: [...(initial?.rowFieldIndices ?? [0])],
    col: [...(initial?.colFieldIndices ?? [])],
  })
  // Grouping modes and label filters are kept by field index (independent of axis
  // and level, so moving levels keeps them); a value filter rides on its value, so
  // removing an earlier value keeps it on the same one.
  let groupings: Record<number, PivotGroupingOption> = $state({})
  let labelFilters: Record<number, PivotLabelFilterOption> = $state({})
  type ValueRow = PivotValueSpec & { filter?: PivotValueFilterOption | undefined }
  let values: ValueRow[] = $state(
    initial?.values !== undefined
      ? [...initial.values]
      : [{ fieldIndex: fields.length > 1 ? 1 : 0, agg: 'sum' }],
  )
  let targetCell = $state(initial?.targetCell ?? '')
  let error: string | null = $state(null)
  const fieldOptions = fields.map((field, index) => ({ value: String(index), label: field.label }))

  const updateValue = (index: number, patch: Partial<ValueRow>): void => {
    values = values.map((value, at) => (at === index ? { ...value, ...patch } : value))
  }
  function moveAxisField(axis: 'row' | 'col', index: number, delta: -1 | 1): void {
    const list = axes[axis]
    const target = index + delta
    if (target < 0 || target >= list.length) return
    ;[list[index], list[target]] = [list[target]!, list[index]!]
  }
  function addAxisField(axis: 'row' | 'col'): void {
    // The first field not yet on this axis.
    const unused = fields.findIndex((_, index) => !axes[axis].includes(index))
    axes[axis].push(unused >= 0 ? unused : 0)
  }
  const groupingValue = (rule: PivotGroupingOption | undefined): string =>
    !rule ? '' : rule.kind === 'date' ? `date:${rule.dateUnit}` : 'range'
  function setGrouping(fieldIndex: number, selected: string): void {
    const next = { ...groupings }
    if (selected === '') delete next[fieldIndex]
    else if (selected === 'range') next[fieldIndex] = { kind: 'range', rangeStep: 100 }
    else
      next[fieldIndex] = {
        kind: 'date',
        dateUnit: selected.slice('date:'.length) as 'year' | 'quarter' | 'month',
      }
    groupings = next
  }
  function setLabelFilter(fieldIndex: number, op: PivotLabelFilterOption['op'] | ''): void {
    const next = { ...labelFilters }
    if (op === '') delete next[fieldIndex]
    else next[fieldIndex] = { op, value: labelFilters[fieldIndex]?.value ?? '' }
    labelFilters = next
  }
  function setValueFilter(index: number, op: PivotValueFilterOption['op'] | ''): void {
    const previous = values[index]?.filter
    // no key at all: the value is then again the one the PivotTable has
    if (op === '') return void delete values[index]?.filter
    updateValue(index, {
      filter:
        op === 'top'
          ? { op, count: previous?.count ?? 10 }
          : op === 'greaterThan'
            ? { op, from: previous?.from ?? 0 }
            : { op, from: previous?.from ?? 0, to: previous?.to ?? 100 },
    })
  }

  function submit(): void {
    if (
      initial &&
      Tools.diffValue(axes.row, initial.rowFieldIndices) &&
      Tools.diffValue(axes.col, initial.colFieldIndices) &&
      Tools.diffValue(values, initial.values) &&
      !Object.keys(groupings).length &&
      !Object.keys(labelFilters).length
    )
      return chrome.closeDialog()
    const rows = axes.row
    const cols = axes.col
    // Repeated levels are meaningless and OOXML forbids them; a field cannot be
    // both a row and a column dimension.
    if (new Set(rows).size !== rows.length) return void (error = t('dlgPivotErrDupRowField'))
    if (new Set(cols).size !== cols.length) return void (error = t('dlgPivotErrDupColField'))
    if (cols.some((index) => rows.includes(index)))
      return void (error = t('dlgPivotErrRowColOverlap'))
    if (cols.length > 0 && values.length !== 1)
      return void (error = t('dlgPivotErrColNeedsSingleValue'))
    if (
      values.some(
        (spec) =>
          spec.formula !== undefined &&
          ((spec.calcName ?? '').trim() === '' || spec.formula.trim() === ''),
      )
    )
      return void (error = t('dlgPivotErrCalcFieldIncomplete'))
    // Groupings and filters only count for fields still on an axis.
    const onAxis = new Set([...rows, ...cols])
    const groupingEntries = Object.entries(groupings)
      .map(([field, rule]) => ({ fieldIndex: Number(field), rule }))
      .filter(({ fieldIndex }) => onAxis.has(fieldIndex))
    if (
      groupingEntries.some(
        ({ rule }) =>
          rule.kind === 'range' && (!Number.isFinite(rule.rangeStep) || rule.rangeStep <= 0),
      )
    )
      return void (error = t('dlgPivotErrRangeStep'))
    const labelEntries = Object.entries(labelFilters)
      .map(([field, rule]) => ({ fieldIndex: Number(field), rule }))
      .filter(({ fieldIndex }) => onAxis.has(fieldIndex))
    if (labelEntries.some(({ rule }) => rule.value.trim() === ''))
      return void (error = t('dlgPivotErrLabelFilterText'))
    const valueEntries = values.flatMap(({ filter }, valueIndex) =>
      filter ? [{ valueIndex, rule: filter }] : [],
    )
    // One value filter at most; it applies to the level-1 row field and excludes
    // that field's label filter.
    if (valueEntries.length > 1) return void (error = t('dlgPivotErrOneValueFilter'))
    if (valueEntries.length === 1 && labelEntries.some(({ fieldIndex }) => fieldIndex === rows[0]))
      return void (error = t('dlgPivotErrFilterConflict'))
    const config: OoXmlPivotConfig = $state.snapshot({
      sourceRange,
      rowFieldIndices: rows,
      colFieldIndices: cols,
      groupings: groupingEntries,
      labelFilters: labelEntries,
      valueFilters: valueEntries,
      values: values.map(({ filter: _filter, ...spec }) => spec),
      targetCell: targetCell.trim() || 'A1',
    })
    error = editing ? chrome.actions.editPivot(config) : chrome.actions.createPivot(config)
    if (error === null) chrome.closeDialog()
  }
</script>

{#snippet axisFields(axis: 'row' | 'col', minCount: number)}
  {@const indices = axes[axis]}
  {#each indices as fieldIndex, i (i)}
    <div class="pivot-row">
      <span class="pivot-level">{t('dlgPivotLevel', { n: i + 1 })}</span>
      <Dropdown
        className="pivot-dd-grow"
        ariaLabel={t('dlgPivotLevel', { n: i + 1 })}
        value={String(fieldIndex)}
        options={fieldOptions}
        onPick={(value) => (axes[axis][i] = Number(value))}
      />
      <Dropdown
        tip={t('dlgPivotGrouping')}
        ariaLabel={t('dlgPivotGrouping')}
        value={groupingValue(groupings[fieldIndex])}
        options={[
          { value: '', label: t('dlgPivotGroupNone') },
          { value: 'date:year', label: t('dlgPivotGroupYear') },
          { value: 'date:quarter', label: t('dlgPivotGroupQuarter') },
          { value: 'date:month', label: t('dlgPivotGroupMonth') },
          { value: 'range', label: t('dlgPivotGroupRange') },
        ]}
        onPick={(value) => setGrouping(fieldIndex, value)}
      />
      {#if groupings[fieldIndex]?.kind === 'range'}
        {@const rule = groupings[fieldIndex]}
        <input
          type="number"
          data-tip={t('dlgPivotRangeStep')}
          aria-label={t('dlgPivotRangeStep')}
          class="cell-input"
          style:width="64px"
          min="1"
          value={rule.kind === 'range' ? rule.rangeStep : 100}
          oninput={(event) =>
            (groupings = {
              ...groupings,
              [fieldIndex]: { kind: 'range', rangeStep: Number(event.currentTarget.value) },
            })}
        />
      {/if}
      <Dropdown
        tip={t('dlgPivotLabelFilter')}
        ariaLabel={t('dlgPivotLabelFilter')}
        value={labelFilters[fieldIndex]?.op ?? ''}
        options={[
          { value: '', label: t('dlgPivotFilterNone') },
          { value: 'equal', label: t('dlgPivotFilterEqual') },
          { value: 'contains', label: t('dlgPivotFilterContains') },
          { value: 'beginsWith', label: t('dlgPivotFilterBeginsWith') },
        ]}
        onPick={(value) => setLabelFilter(fieldIndex, value)}
      />
      {#if labelFilters[fieldIndex]}
        <input
          type="text"
          data-tip={t('dlgPivotLabelFilterText')}
          aria-label={t('dlgPivotLabelFilterText')}
          class="cell-input"
          placeholder={t('dlgPivotFilterTextPlaceholder')}
          style:width="76px"
          value={labelFilters[fieldIndex].value}
          oninput={(event) =>
            (labelFilters = {
              ...labelFilters,
              [fieldIndex]: { op: labelFilters[fieldIndex]!.op, value: event.currentTarget.value },
            })}
        />
      {/if}
      <button
        type="button"
        class="secondary pivot-mini"
        disabled={i === 0}
        data-tip={t('dlgPivotMoveUp')}
        aria-label={t('dlgPivotMoveUp')}
        onclick={() => moveAxisField(axis, i, -1)}>↑</button
      >
      <button
        type="button"
        class="secondary pivot-mini"
        disabled={i === indices.length - 1}
        data-tip={t('dlgPivotMoveDown')}
        aria-label={t('dlgPivotMoveDown')}
        onclick={() => moveAxisField(axis, i, 1)}>↓</button
      >
      {#if indices.length > minCount}
        <button
          type="button"
          class="secondary pivot-mini"
          data-tip={t('dlgPivotRemoveLevel')}
          aria-label={t('dlgPivotRemoveLevel')}
          onclick={() => axes[axis].splice(i, 1)}>✕</button
        >
      {/if}
    </div>
  {/each}
  {#if indices.length < Math.min(8, fields.length)}
    <button type="button" class="secondary pivot-add" onclick={() => addAxisField(axis)}
      >{t('dlgPivotAddField')}</button
    >
  {/if}
{/snippet}

<Dialog
  label={editing ? t('dlgPivotEditTitle') : t('dlgPivotCreateTitle')}
  className="pivot-dialog"
  onClose={chrome.closeDialog}
  title={editing ? t('dlgPivotEditTitle') : t('dlgPivotCreateTitle')}
>
  {#if fields.length === 0}
    <p class="dialog-note">{t('dlgPivotNoFields')}</p>
  {:else}
    <div class="dialog-grid">
      <label>
        {t('dlgPivotSourceRange')}
        <input type="text" class="cell-input pivot-source" value={sourceRange} readonly />
      </label>
      <fieldset class="dialog-span pivot-fieldset">
        <legend>{t('dlgPivotRowFields')}</legend>
        {@render axisFields('row', 1)}
      </fieldset>
      <fieldset class="dialog-span pivot-fieldset">
        <legend>{t('dlgPivotColFields')}</legend>
        {#if axes.col.length === 0}<p class="dialog-note pivot-empty">
            {t('dlgPivotNoColFields')}
          </p>{/if}
        {@render axisFields('col', 0)}
      </fieldset>
      <fieldset class="dialog-span pivot-fieldset">
        <legend>{t('dlgPivotValues')}</legend>
        {#each values as spec, i (i)}
          <div class="pivot-row">
            {#if spec.formula !== undefined}
              <!-- Calculated field: name and formula (Profit = Revenue-Cost). -->
              <input
                type="text"
                class="cell-input"
                placeholder={t('dlgPivotCalcNamePlaceholder')}
                aria-label={t('dlgPivotCalcNamePlaceholder')}
                value={spec.calcName ?? ''}
                oninput={(event) => updateValue(i, { calcName: event.currentTarget.value })}
                style:width="90px"
              />
              <span class="pivot-level">=</span>
              <input
                type="text"
                class="cell-input pivot-formula"
                placeholder={t('dlgPivotCalcFormulaPlaceholder')}
                aria-label={t('dlgPivotCalcFormulaPlaceholder')}
                value={spec.formula}
                oninput={(event) => updateValue(i, { formula: event.currentTarget.value })}
              />
            {:else}
              <Dropdown
                className="pivot-dd-grow"
                ariaLabel={t('dlgPivotValues')}
                value={String(spec.fieldIndex)}
                options={fieldOptions}
                onPick={(value) => updateValue(i, { fieldIndex: Number(value) })}
              />
              <Dropdown
                ariaLabel={t('dlgSubtotalFunction')}
                value={spec.agg}
                options={AGG_LABELS.map(([agg, label]) => ({ value: agg, label: t(label) }))}
                onPick={(value) => updateValue(i, { agg: value })}
              />
            {/if}
            <Dropdown
              tip={t('dlgPivotShowAs')}
              ariaLabel={t('dlgPivotShowAs')}
              value={spec.showDataAs ?? ''}
              options={SHOW_DATA_AS.map(([value, label]) => ({ value, label: t(label) }))}
              onPick={(value) => updateValue(i, { showDataAs: value === '' ? undefined : value })}
            />
            <Dropdown
              tip={t('dlgPivotValueFilter')}
              ariaLabel={t('dlgPivotValueFilter')}
              value={spec.filter?.op ?? ''}
              options={[
                { value: '', label: t('dlgPivotFilterNone') },
                { value: 'top', label: t('dlgPivotFilterTopN') },
                { value: 'greaterThan', label: t('dlgPivotFilterGreaterThan') },
                { value: 'between', label: t('dlgPivotFilterBetween') },
              ]}
              onPick={(value) => setValueFilter(i, value)}
            />
            {#if spec.filter?.op === 'top'}
              <input
                type="number"
                data-tip={t('dlgPivotTopNCount')}
                aria-label={t('dlgPivotTopNCount')}
                class="cell-input"
                style:width="52px"
                min="1"
                value={spec.filter.count ?? 10}
                oninput={(event) =>
                  updateValue(i, {
                    filter: { op: 'top', count: Number(event.currentTarget.value) },
                  })}
              />
            {:else if spec.filter?.op === 'greaterThan'}
              <input
                type="number"
                data-tip={t('dlgPivotGreaterThanValue')}
                aria-label={t('dlgPivotGreaterThanValue')}
                class="cell-input"
                style:width="64px"
                value={spec.filter.from ?? 0}
                oninput={(event) =>
                  updateValue(i, {
                    filter: { op: 'greaterThan', from: Number(event.currentTarget.value) },
                  })}
              />
            {:else if spec.filter?.op === 'between'}
              <input
                type="number"
                data-tip={t('dlgPivotBetweenFrom')}
                aria-label={t('dlgPivotBetweenFrom')}
                class="cell-input"
                style:width="56px"
                value={spec.filter.from ?? 0}
                oninput={(event) =>
                  updateValue(i, {
                    filter: {
                      op: 'between',
                      from: Number(event.currentTarget.value),
                      to: spec.filter?.to ?? 100,
                    },
                  })}
              />
              <input
                type="number"
                data-tip={t('dlgPivotBetweenTo')}
                aria-label={t('dlgPivotBetweenTo')}
                class="cell-input"
                style:width="56px"
                value={spec.filter.to ?? 100}
                oninput={(event) =>
                  updateValue(i, {
                    filter: {
                      op: 'between',
                      from: spec.filter?.from ?? 0,
                      to: Number(event.currentTarget.value),
                    },
                  })}
              />
            {/if}
            {#if values.length > 1}
              <button
                type="button"
                class="secondary pivot-mini"
                aria-label="{t('dlgRangeDelete')}: {t('dlgPivotValues')} {i + 1}"
                onclick={() => (values = values.filter((_, at) => at !== i))}>✕</button
              >
            {/if}
          </div>
        {/each}
        {#if values.length < 8}
          <span class="pivot-add-row">
            <button
              type="button"
              class="secondary pivot-add"
              onclick={() => (values = [...values, { fieldIndex: 0, agg: 'sum' }])}
              >{t('dlgPivotAddValue')}</button
            >
            <!-- Calculated rows sum in-group values; the formula works on the sums. -->
            <button
              type="button"
              class="secondary pivot-add"
              onclick={() =>
                (values = [...values, { fieldIndex: -1, agg: 'sum', calcName: '', formula: '' }])}
              >{t('dlgPivotAddCalc')}</button
            >
          </span>
        {/if}
      </fieldset>
      <label>
        {t('dlgPivotTargetCell')}
        <input
          type="text"
          class="cell-input"
          placeholder={t('dlgPivotTargetPlaceholder')}
          value={targetCell}
          disabled={editing}
          data-tip={editing ? t('dlgPivotTargetLocked') : undefined}
          oninput={(event) => (targetCell = event.currentTarget.value.toUpperCase())}
          style:width="80px"
        />
      </label>
      <p class="dialog-note dialog-span">{t('dlgPivotNote')}</p>
    </div>
  {/if}
  {#if error}<p class="dialog-note dialog-error" role="alert">{error}</p>{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={chrome.closeDialog}>{t('dlgCancel')}</button>
    {#if fields.length > 0}
      <button class="gladoffice-dialog-primary" onclick={submit}
        >{editing ? t('dlgApply') : t('dlgCreate')}</button
      >
    {/if}
  </div>
</Dialog>
