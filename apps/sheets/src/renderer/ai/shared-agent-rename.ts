// SPDX-License-Identifier: Apache-2.0
import {
  ICommandService,
  type IAccessor,
  type ICommand,
  type IExecutionOptions,
} from '@univerjs/core'
import {
  SetRangeValuesMutation,
  SetWorksheetNameCommand,
  SetWorksheetNameMutation,
  SheetInterceptorService,
} from '@univerjs/sheets'
import type { OpExecutorContext } from '../op-executor'
import { SheetsAgentError, type SheetsAgentGuard } from './shared-agent'
import { reserveSheetsMutations, sheetsJournalPermit } from './shared-agent-mutation-authority'

const active = new WeakSet<ICommandService>()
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
 * Run the real native rename handler, preserving command events and native history.
 * Its captured mutation sequence gets exact private permits, never an owned-depth
 * bypass. Descriptors are restored in finally, including after observer failure.
 */
export function applyReservedSheetRename(
  ctx: OpExecutorContext,
  sheetId: string,
  name: string,
  guard: SheetsAgentGuard,
): void {
  guard.assertCurrent()
  const commands = ctx.runtime.univer.__getInjector().get(ICommandService)
  if (active.has(commands))
    throw new SheetsAgentError('conflict', 'A workbook rename is already active')
  const sourceCurrent = () =>
    ctx.lazyWorkbookRef.current === ctx.state &&
    ctx.runtime.univerAPI.getActiveWorkbook()?.getWorkbook() === ctx.workbook.getWorkbook()
  const checkSource = () => {
    if (guard.assertSourceCurrent) guard.assertSourceCurrent()
    else guard.assertCurrent()
    if (!sourceCurrent()) throw new SheetsAgentError('stale', 'The workbook source changed')
  }
  checkSource()
  if (ctx.state.flags.preloadRunning || ctx.state.loadingKeys.size || ctx.state.recalc.running)
    throw new SheetsAgentError('conflict', 'Workbook loading or recalculation is still active')
  const invocationOptions: IExecutionOptions = {}
  const params = { unitId: ctx.workbook.getId(), subUnitId: sheetId, name }
  const executionStack = () =>
    (commands as unknown as { _commandExecutionStack?: { id: string; params?: object }[] })
      ._commandExecutionStack
  const priorFrames = new Set(executionStack())
  let rawCommitted = false
  let failed = false
  let failure: unknown
  let lease: ReturnType<typeof reserveSheetsMutations> | undefined
  const originals: ICommand[] = [
    SetWorksheetNameCommand,
    SetWorksheetNameMutation,
    SetRangeValuesMutation,
  ] as ICommand[]
  const installed: ICommand[] = []
  active.add(commands)
  try {
    for (const original of originals) {
      const wrapped: ICommand = {
        ...original,
        handler(accessor, input, executionOptions) {
          if (original.id !== SetWorksheetNameCommand.id) {
            const result = original.handler(accessor, input, executionOptions)
            // This executes directly after the actual raw mutation handler,
            // before any command service observer can throw or swap the source.
            if (result === true && sheetsJournalPermit(executionOptions)) rawCommitted = true
            return result
          }
          if (executionOptions !== invocationOptions)
            return original.handler(accessor, input, executionOptions)
          checkSource()
          const interceptor = accessor.get(SheetInterceptorService)
          let expected: { id: string; params?: object }[] = []
          let index = 0
          const commandFacade = {
            syncExecuteCommand(id: string, mutationParams: object) {
              const captured = expected[index]
              if (
                !lease ||
                !captured ||
                id !== captured.id ||
                canonical(mutationParams) !== canonical(captured.params)
              )
                throw new SheetsAgentError(
                  'indeterminate',
                  'Native rename diverged from its captured mutations',
                )
              const result = lease.execute(index++)
              if (result) guard.committed()
              return result
            },
          }
          const interceptorFacade = {
            onCommandExecute(info: Parameters<typeof interceptor.onCommandExecute>[0]) {
              checkSource()
              const captured = structuredClone(interceptor.onCommandExecute(info))
              // Interceptors run before this sequence's lease exists. Do not let
              // an accepted manual edit become part of the captured rename plan.
              guard.assertCurrent()
              expected = [
                ...(captured.preRedos ?? []),
                { id: SetWorksheetNameMutation.id, params },
                ...captured.redos,
              ]
              if (
                expected.some(
                  (mutation) =>
                    mutation.id !== SetWorksheetNameMutation.id &&
                    mutation.id !== SetRangeValuesMutation.id,
                )
              )
                throw new SheetsAgentError(
                  'conflict',
                  'This rename affects features that cannot yet be reserved',
                )
              lease = reserveSheetsMutations({
                commands,
                journal: ctx.state.editJournal,
                unitId: params.unitId,
                mutations: expected as { id: string; params: Record<string, unknown> }[],
                isCurrent: sourceCurrent,
                assertCurrent: checkSource,
              })
              return captured
            },
          }
          const scoped = {
            get(id: unknown, ...rest: unknown[]) {
              if (id === ICommandService) return commandFacade
              if (id === SheetInterceptorService) return interceptorFacade
              return (accessor.get as (...args: unknown[]) => unknown)(id, ...rest)
            },
          } as IAccessor
          return original.handler(scoped, input, executionOptions)
        },
      }
      installed.push(original)
      commands.unregisterCommand(original.id)
      commands.registerCommand(wrapped)
    }
    const result = commands.syncExecuteCommand(
      SetWorksheetNameCommand.id,
      params,
      invocationOptions,
    )
    if (!result)
      throw new SheetsAgentError(
        rawCommitted ? 'indeterminate' : 'conflict',
        'The native sheet rename was not acknowledged',
      )
    checkSource()
  } catch (error) {
    failed = true
    failure = rawCommitted
      ? new SheetsAgentError(
          'indeterminate',
          'The native rename committed before its acknowledgement failed',
        )
      : error
  } finally {
    // The outer command begins before its inner mutation lease. A staging or
    // observer exception also skips Univer's normal root-frame cleanup.
    const stack = executionStack()
    for (const frame of stack?.slice() ?? [])
      if (
        !priorFrames.has(frame) &&
        frame.id === SetWorksheetNameCommand.id &&
        frame.params === params
      ) {
        const index = stack!.indexOf(frame)
        if (index >= 0) stack!.splice(index, 1)
      }
    try {
      lease?.release()
      if (!commands.disposed())
        for (const original of installed.reverse()) {
          commands.unregisterCommand(original.id)
          commands.registerCommand(original)
        }
    } catch (error) {
      failed = true
      failure = rawCommitted
        ? new SheetsAgentError(
            'indeterminate',
            'Native rename committed before descriptor restoration failed',
          )
        : error
    } finally {
      active.delete(commands)
    }
  }
  if (failed) throw failure
}
