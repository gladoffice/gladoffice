// SPDX-License-Identifier: Apache-2.0
import {
  CommandType,
  ICommandService,
  type IAccessor,
  type ICommand,
  type ICellData,
} from '@univerjs/core'
import {
  SetWorksheetNameCommand,
  SetWorksheetNameMutation,
  SetRangeValuesCommand,
  SetRangeValuesMutation,
  SetWorksheetRowAutoHeightMutation,
  SheetInterceptorService,
  SetNumfmtMutation,
} from '@univerjs/sheets'
import { SetNumfmtCommand } from '@univerjs/preset-sheets-core'
import { parseAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { MAX_RANGE_OP_CELLS } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { OpExecutorContext } from '../op-executor'
import { SheetsAgentError, type SheetsAgentGuard } from './shared-agent'
import { assertSheetsSourceQuiescent, type SheetsSourceHold } from './shared-agent-source-activity'
import { isSheetsOwnedExecution, reserveSheetsMutations } from './shared-agent-mutation-authority'

export type SheetsSourceCommand =
  | {
      kind: 'cells'
      sheetId: string
      address: string
      value: ICellData
    }
  | {
      kind: 'sheet-name'
      sheetId: string
      name: string
    }
  | {
      kind: 'number-format'
      sheetId: string
      values: { row: number; col: number; pattern: string }[]
    }
const canonical = (value: unknown): string => {
  const root =
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'trigger'))
      : value
  return JSON.stringify(root, (_key, entry: unknown) =>
    entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a.localeCompare(b)))
      : entry,
  )
}

/**
 * One held source lease for exact native cell, rename and number-format roots. The real native
 * handler derives its interceptor/height effects after primary adoption; capture
 * each actual output before executing it, never authorize an observer by depth.
 * This is serialized adoption, not a staged rollback or public output capability.
 */
export function reserveSheetsSourceSequence(
  ctx: OpExecutorContext,
  roots: readonly SheetsSourceCommand[],
  guard: SheetsAgentGuard,
  hold?: SheetsSourceHold,
) {
  guard.assertCurrent()
  const commands = ctx.runtime.univer.__getInjector().get(ICommandService)
  const sourceCurrent = () =>
    ctx.lazyWorkbookRef.current === ctx.state &&
    ctx.runtime.univerAPI.getActiveWorkbook()?.getWorkbook() === ctx.workbook.getWorkbook()
  const checkSource = () => {
    if (guard.assertSourceCurrent) guard.assertSourceCurrent()
    else guard.assertCurrent()
    if (!sourceCurrent()) throw new SheetsAgentError('stale', 'The workbook source changed')
  }
  if (ctx.state.flags.preloadRunning || ctx.state.loadingKeys.size || ctx.state.recalc.running)
    throw new SheetsAgentError('conflict', 'Workbook loading or recalculation is still active')
  try {
    assertSheetsSourceQuiescent(ctx.state.editJournal, hold)
  } catch {
    throw new SheetsAgentError('conflict', 'Workbook save or loading work is still active')
  }
  const captured = structuredClone(roots).map((root) => {
    if (root.kind === 'number-format')
      return {
        id: SetNumfmtCommand.id,
        type: CommandType.COMMAND,
        params: { unitId: ctx.workbook.getId(), subUnitId: root.sheetId, values: root.values },
      }
    if (root.kind === 'sheet-name')
      return {
        id: SetWorksheetNameCommand.id,
        type: CommandType.COMMAND,
        params: { unitId: ctx.workbook.getId(), subUnitId: root.sheetId, name: root.name },
      }
    const { row, column } = parseAddress(root.address)
    return {
      id: SetRangeValuesCommand.id,
      type: CommandType.COMMAND,
      params: {
        unitId: ctx.workbook.getId(),
        subUnitId: root.sheetId,
        range: { startRow: row, endRow: row, startColumn: column, endColumn: column },
        value: { [row]: { [column]: root.value } },
      },
    }
  })
  let rawCommitted = false
  const installed: ICommand[] = []
  const lease = reserveSheetsMutations({
    commands,
    journal: ctx.state.editJournal,
    unitId: ctx.workbook.getId(),
    mutations: captured,
    isCurrent: sourceCurrent,
    assertCurrent: checkSource,
    ...(hold ? { hold } : {}),
  })
  let released = false
  const restore = () => {
    if (released) return
    released = true
    try {
      if (!commands.disposed())
        for (const original of installed.reverse()) {
          commands.unregisterCommand(original.id)
          commands.registerCommand(original)
        }
    } finally {
      lease.release()
    }
  }
  const originals = [
    SetWorksheetNameCommand,
    SetWorksheetNameMutation,
    SetRangeValuesCommand,
    SetRangeValuesMutation,
    SetWorksheetRowAutoHeightMutation,
    SetNumfmtCommand,
    SetNumfmtMutation,
  ] as ICommand[]
  try {
    for (const original of originals) {
      // Optional plugins must not gain commands merely because a cell inverse
      // temporarily reserves core handlers.
      if (!commands.hasCommand(original.id)) continue
      const wrapped: ICommand = {
        ...original,
        handler(accessor, input, executionOptions) {
          if (!isSheetsOwnedExecution(executionOptions))
            return original.handler(accessor, input, executionOptions)
          if (original.type === CommandType.MUTATION) {
            const result = original.handler(accessor, input, executionOptions)
            if (result === true) rawCommitted = true
            return result
          }
          checkSource()
          const params = input as { unitId: string; subUnitId: string; value: object; name: string }
          const rename = original.id === SetWorksheetNameCommand.id
          const numberFormat = original.id === SetNumfmtCommand.id
          const interceptor = accessor.get(SheetInterceptorService)
          const expected: { id: string; params?: object }[] =
            rename || numberFormat
              ? []
              : [
                  {
                    id: SetRangeValuesMutation.id,
                    params: {
                      unitId: params.unitId,
                      subUnitId: params.subUnitId,
                      cellValue: params.value,
                    },
                  },
                ]
          let index = 0
          const capture = (result: ReturnType<typeof interceptor.onCommandExecute>) => {
            const frozen = structuredClone(result)
            const mutations = rename
              ? [
                  ...(frozen.preRedos ?? []),
                  {
                    id: SetWorksheetNameMutation.id,
                    params: {
                      unitId: params.unitId,
                      subUnitId: params.subUnitId,
                      name: params.name,
                    },
                  },
                  ...frozen.redos,
                ]
              : frozen.redos
            const allowed = rename
              ? [SetWorksheetNameMutation.id, SetRangeValuesMutation.id]
              : [SetRangeValuesMutation.id, SetWorksheetRowAutoHeightMutation.id]
            if (mutations.some((mutation) => !allowed.includes(mutation.id)))
              throw new SheetsAgentError(
                rawCommitted ? 'indeterminate' : 'conflict',
                'This native command affects features that cannot yet be reserved',
              )
            expected.push(...mutations)
            return frozen
          }
          const commandFacade = {
            syncExecuteCommand(id: string, mutationParams: object) {
              if (numberFormat) {
                if (id !== SetNumfmtMutation.id)
                  throw new SheetsAgentError(
                    rawCommitted ? 'indeterminate' : 'conflict',
                    'Unexpected number-format mutation',
                  )
                expected.push({ id, params: structuredClone(mutationParams) })
              }
              const next = expected[index++]
              if (!next || next.id !== id || canonical(next.params) !== canonical(mutationParams))
                throw new SheetsAgentError(
                  'indeterminate',
                  'Native source command diverged from its captured mutations',
                )
              const result = lease.executeCaptured({
                id,
                params: next.params as Record<string, unknown>,
              })
              if (result) guard.committed()
              return result
            },
          }
          const interceptorFacade = {
            onCommandExecute(info: Parameters<typeof interceptor.onCommandExecute>[0]) {
              checkSource()
              return capture(interceptor.onCommandExecute(info))
            },
            generateMutationsOfAutoHeight(
              info: Parameters<typeof interceptor.generateMutationsOfAutoHeight>[0],
            ) {
              checkSource()
              return capture(interceptor.generateMutationsOfAutoHeight(info))
            },
          }
          const scoped = {
            get(id: unknown, ...rest: unknown[]) {
              if (id === ICommandService) return commandFacade
              if (id === SheetInterceptorService) return interceptorFacade
              return (accessor.get as (...args: unknown[]) => unknown)(id, ...rest)
            },
          } as IAccessor
          const result = original.handler(scoped, input, executionOptions)
          if (index !== expected.length)
            throw new SheetsAgentError(
              'indeterminate',
              'Native source command did not consume its captured mutations',
            )
          return result
        },
      }
      installed.push(original)
      commands.unregisterCommand(original.id)
      commands.registerCommand(wrapped)
    }
  } catch (error) {
    restore()
    throw error
  }
  return {
    execute(index: number) {
      try {
        if (!lease.execute(index))
          throw new SheetsAgentError(
            rawCommitted ? 'indeterminate' : 'conflict',
            'Native source inverse was not acknowledged',
          )
        checkSource()
      } catch (error) {
        if (rawCommitted)
          throw new SheetsAgentError(
            'indeterminate',
            'Native source inverse committed before acknowledgement failed',
          )
        throw error
      }
    },
    journal: lease.journal,
    release: restore,
  }
}

/** Shared AI only; guard forward commitment without widening selective capture. */
export function applyReservedNumberFormat(
  ctx: OpExecutorContext,
  sheetId: string,
  range: string,
  pattern: string,
  guard: SheetsAgentGuard,
): void {
  const bounds = parseRange(range)
  if (
    (bounds.endRow - bounds.startRow + 1) * (bounds.endColumn - bounds.startColumn + 1) >
    MAX_RANGE_OP_CELLS
  )
    throw new SheetsAgentError(
      'conflict',
      'Number-format reservation exceeds the existing operation budget',
    )
  const values: { row: number; col: number; pattern: string }[] = []
  for (let row = bounds.startRow; row <= bounds.endRow; row++)
    for (let col = bounds.startColumn; col <= bounds.endColumn; col++)
      values.push({ row, col, pattern })
  const lease = reserveSheetsSourceSequence(
    ctx,
    [{ kind: 'number-format', sheetId, values }],
    guard,
  )
  try {
    lease.execute(0)
  } finally {
    lease.release()
  }
}
