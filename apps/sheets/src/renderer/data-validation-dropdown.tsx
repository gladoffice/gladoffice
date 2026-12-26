// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { PointerEvent as ReactPointerEvent } from 'react'
import { ILayoutService } from '@univerjs/ui'
import { isComposing } from '@gladoffice/ui/composing'
import { menuRowsKey } from '@gladoffice/ui/svelte/menu'

import { isModalOpen } from './global-shortcuts'
import { useI18n } from './i18n/locale'
import { GRID } from './univer-menu-keys'
import type { UniverRuntime, UniverWorksheet } from './univer-state'

const LIST = '[data-u-comp="sheets-dropdown-list"]'
/** a choice; Univer's rows have no role or name of their own */
const LIST_ROW = 'div.univer-cursor-pointer'
const DROPDOWN_COMPONENT_KEY = 'gladoffice-active-data-validation-dropdown'
const INPUT_MESSAGE_COMPONENT_KEY = 'gladoffice-active-data-validation-input-message'
const SHOW_DROPDOWN_COMMAND = 'sheet.operation.show-data-validation-dropdown'
const HIDE_DROPDOWN_COMMAND = 'sheet.operation.hide-data-validation-dropdown'
const DROPDOWN_SIZE = 14
const INPUT_MESSAGE_WIDTH = 108
const INPUT_MESSAGE_LINE_HEIGHT = 12
const INPUT_MESSAGE_PADDING_HEIGHT = 16
const INPUT_MESSAGE_MAX_HEIGHT = 180
const INPUT_MESSAGE_UNITS_PER_LINE = 20

interface ValidationLike {
  readonly rule?: {
    readonly showDropDown?: boolean
    readonly showInputMessage?: boolean
    readonly promptTitle?: string
    readonly prompt?: string
  }
  getCriteriaType(): string
}

interface ActiveValidationTarget {
  readonly unitId: string
  readonly sheetId: string
  readonly row: number
  readonly column: number
  readonly validation: ValidationLike
  readonly range: ReturnType<UniverWorksheet['getRange']>
  readonly worksheet: UniverWorksheet
}

interface DataValidationInputMessage {
  readonly title: string
  readonly prompt: string
}

function rangePixelHeight(target: ActiveValidationTarget): number {
  let height = 0
  for (let row = target.range.getRow(); row <= target.range.getLastRow(); row += 1) {
    height += target.worksheet.getRowHeight(row)
  }
  return height
}

export function shouldShowDataValidationDropdown(
  validation: ValidationLike | null | void,
): boolean {
  return validation?.getCriteriaType() === 'list' && validation.rule?.showDropDown !== false
}

export function getDataValidationInputMessage(
  validation: ValidationLike | null | void,
): DataValidationInputMessage | null {
  if (validation?.rule?.showInputMessage !== true) return null
  const title = validation.rule.promptTitle ?? ''
  const prompt = validation.rule.prompt ?? ''
  return title || prompt ? { title, prompt } : null
}

function textDisplayUnits(value: string): number {
  let units = 0
  for (const character of value) units += character.codePointAt(0)! > 0xff ? 2 : 1
  return units
}

export function dataValidationInputMessageHeight(message: DataValidationInputMessage): number {
  const linesFor = (value: string): number =>
    value
      ? value
          .split(/\r\n?|\n/)
          .reduce(
            (total, line) =>
              total + Math.max(1, Math.ceil(textDisplayUnits(line) / INPUT_MESSAGE_UNITS_PER_LINE)),
            0,
          )
      : 0
  const lines = Math.max(1, linesFor(message.title) + linesFor(message.prompt))
  return Math.min(
    INPUT_MESSAGE_MAX_HEIGHT,
    INPUT_MESSAGE_PADDING_HEIGHT + lines * INPUT_MESSAGE_LINE_HEIGHT,
  )
}

function resolveActiveValidationTarget(runtime: UniverRuntime): ActiveValidationTarget | null {
  try {
    const workbook = runtime.univerAPI.getActiveWorkbook()
    const worksheet = workbook?.getActiveSheet()
    const cell = workbook?.getActiveCell()
    if (!workbook || !worksheet || !cell) return null
    const row = cell.getRow()
    const column = cell.getColumn()
    if (!Number.isInteger(row) || !Number.isInteger(column) || row < 0 || column < 0) return null
    const range = worksheet.getCellMergeData(row, column) ?? worksheet.getRange(row, column, 1, 1)
    const validation = range.getDataValidation()
    if (!validation) return null
    return {
      unitId: workbook.getId(),
      sheetId: worksheet.getSheetId(),
      row,
      column,
      validation,
      range,
      worksheet,
    }
  } catch {
    return null
  }
}

function resolveActiveDropdownTarget(runtime: UniverRuntime): ActiveValidationTarget | null {
  const target = resolveActiveValidationTarget(runtime)
  return target && shouldShowDataValidationDropdown(target.validation) ? target : null
}

export function openActiveDataValidationDropdown(
  runtime: UniverRuntime,
  event?: Pick<ReactPointerEvent<HTMLButtonElement>, 'preventDefault' | 'stopPropagation'>,
): void {
  event?.preventDefault()
  event?.stopPropagation()
  const target = resolveActiveDropdownTarget(runtime)
  if (!target) return
  const { unitId, sheetId: subUnitId, row, column, worksheet } = target
  // Univer skips vertical reveal in frozen columns. Aim inside the scrolling pane.
  const col =
    column < worksheet.getFreeze().startColumn ? worksheet.getVisibleRange()!.startColumn : column
  // as when its editor opens: over a cell out of view Univer hides the list, which has the focus
  void runtime.univerAPI.executeCommand('sheet.operation.scroll-to-range', {
    range: { startRow: row, endRow: row, startColumn: col, endColumn: col },
  })
  // Univer handles grid keys at window capture, before the list mounts and takes focus.
  document.activeElement?.closest<HTMLElement>(GRID)?.blur()
  void runtime.univerAPI.executeCommand(SHOW_DROPDOWN_COMMAND, { unitId, subUnitId, row, column })
}

function DataValidationDropdownButton({
  runtime,
}: {
  readonly runtime: UniverRuntime
}): React.JSX.Element {
  const { t } = useI18n()
  return (
    <button
      type="button"
      className="data-validation-dropdown-button"
      aria-label={t('appDataValidation')}
      tabIndex={-1}
      onPointerDown={(event) => openActiveDataValidationDropdown(runtime, event)}
    >
      <svg aria-hidden="true" viewBox="0 0 10 10">
        <path d="M1.5 3.25 5 6.75l3.5-3.5Z" />
      </svg>
    </button>
  )
}

function DataValidationInputMessage({
  runtime,
}: {
  readonly runtime: UniverRuntime
}): React.JSX.Element | null {
  const target = resolveActiveValidationTarget(runtime)
  const message = getDataValidationInputMessage(target?.validation)
  if (!message) return null
  return (
    <div className="data-validation-input-message" role="note">
      {message.title ? (
        <div className="data-validation-input-message-title">{message.title}</div>
      ) : null}
      {message.prompt ? <div>{message.prompt}</div> : null}
    </div>
  )
}

/**
 * Excel renders validation UI as active-cell chrome: the dropdown is attached
 * outside the right edge and the optional input message starts at the cell's
 * horizontal midpoint below it. Anchored DOM layers follow scroll and zoom.
 */
export function installActiveCellDataValidationChrome(runtime: UniverRuntime): {
  dispose(): void
} {
  let dropdownFloating: { dispose(): void } | null = null
  let inputMessageFloating: { dispose(): void } | null = null
  let targetKey = ''
  let disposed = false

  const componentDisposables = [
    runtime.univerAPI.registerComponent(DROPDOWN_COMPONENT_KEY, () => (
      <DataValidationDropdownButton runtime={runtime} />
    )),
    runtime.univerAPI.registerComponent(INPUT_MESSAGE_COMPONENT_KEY, () => (
      <DataValidationInputMessage runtime={runtime} />
    )),
  ]

  const clear = (): void => {
    dropdownFloating?.dispose()
    inputMessageFloating?.dispose()
    dropdownFloating = null
    inputMessageFloating = null
    targetKey = ''
  }

  const sync = (force = false): void => {
    if (disposed) return
    const target = resolveActiveValidationTarget(runtime)
    const inputMessage = getDataValidationInputMessage(target?.validation)
    const showDropdown = target ? shouldShowDataValidationDropdown(target.validation) : false
    const nextKey = target
      ? JSON.stringify([
          target.unitId,
          target.sheetId,
          target.row,
          target.column,
          showDropdown,
          inputMessage?.title ?? '',
          inputMessage?.prompt ?? '',
        ])
      : ''
    if (!force && (dropdownFloating || inputMessageFloating) && nextKey === targetKey) return
    clear()
    if (!target) return
    if (showDropdown) {
      const cellHeight = rangePixelHeight(target)
      const height = Math.min(DROPDOWN_SIZE, Math.max(1, cellHeight))
      dropdownFloating =
        target.worksheet.addFloatDomToRange(
          target.range,
          {
            componentKey: DROPDOWN_COMPONENT_KEY,
            allowTransform: false,
            eventPassThrough: false,
          },
          {
            width: DROPDOWN_SIZE,
            height,
            marginX: '100%',
            marginY: 0,
            verticalOffsetAlign: 'bottom',
          },
          DROPDOWN_COMPONENT_KEY,
        ) ?? null
    }
    if (inputMessage) {
      inputMessageFloating =
        target.worksheet.addFloatDomToRange(
          target.range,
          {
            componentKey: INPUT_MESSAGE_COMPONENT_KEY,
            allowTransform: false,
            eventPassThrough: true,
          },
          {
            width: INPUT_MESSAGE_WIDTH,
            height: dataValidationInputMessageHeight(inputMessage),
            marginX: '50%',
            marginY: '100%',
          },
          INPUT_MESSAGE_COMPONENT_KEY,
        ) ?? null
    }
    if (dropdownFloating || inputMessageFloating) targetKey = nextKey
  }

  const toGrid = () => runtime.univer.__getInjector().get(ILayoutService).focus()

  /** The open list has the focus, where the grid's own keys do not reach; Univer gives it none. */
  const listKey = (event: KeyboardEvent, list: Element): void => {
    const { key } = event
    const search = list.querySelector('input')
    const rows = [...list.querySelectorAll<HTMLElement>(LIST_ROW)]
    const row = rows.find((choice) => choice === document.activeElement)
    if (key === 'Enter') {
      event.preventDefault()
      // what is searched for takes the first match
      const picked = row ?? (search?.value ? rows[0] : undefined)
      if (!picked) return
      picked.click()
      toGrid()
      return
    }
    if (!row && (key === 'Home' || key === 'End')) return
    if (key === 'Tab') event.preventDefault()
    for (const choice of rows) choice.tabIndex = -1
    const close = () => {
      void runtime.univerAPI.executeCommand(HIDE_DROPDOWN_COMMAND, {})
      toGrid()
    }
    menuRowsKey(event, close, rows)
    // a letter typed on a choice goes on in the search field
    if (row && /^\S$/u.test(key) && !event.ctrlKey && !event.metaKey) search?.focus()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as Element
    const list = target.closest(LIST)
    if (isComposing(event)) {
      if (list && target.matches(LIST_ROW)) list.querySelector('input')?.focus()
      return
    }
    if (list) return listKey(event, list)
    if (event.key !== 'ArrowDown' || !event.altKey) return
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return
    if (!target.closest(GRID) || isModalOpen()) return
    if (runtime.univerAPI.getActiveWorkbook()?.isCellEditing()) return
    openActiveDataValidationDropdown(runtime, event)
  }
  document.addEventListener('keydown', onKeyDown)

  const disposables = [
    runtime.univerAPI.addEvent(runtime.univerAPI.Event.SelectionChanged, () => sync()),
    runtime.univerAPI.addEvent(runtime.univerAPI.Event.ActiveSheetChanged, () => sync()),
    runtime.univerAPI.addEvent(runtime.univerAPI.Event.CommandExecuted, ({ id }) => {
      if (id.includes('data-validation')) sync(true)
    }),
  ]
  sync()

  return {
    dispose: () => {
      disposed = true
      clear()
      document.removeEventListener('keydown', onKeyDown)
      for (const disposable of disposables) disposable.dispose()
      for (const disposable of componentDisposables) disposable.dispose()
    },
  }
}
