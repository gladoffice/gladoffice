// SPDX-License-Identifier: Apache-2.0
import {
  CommandType,
  CustomCommandExecutionError,
  type ICommandService,
  type IExecutionOptions,
} from '@univerjs/core'
import { reserveSheetsSourceActivity, type SheetsSourceHold } from './shared-agent-source-activity'
import type { EditJournal } from '../edit-journal'

/** Private source authority. This alone is NOT an editor output reservation. */
interface CapturedMutation {
  id: string
  params: Record<string, unknown>
  type?: CommandType
}
interface Reservation {
  journal: EditJournal
  current(): boolean
  active: boolean
}
export interface SheetsJournalOperation {
  kind: 'cells' | 'sheet-name' | 'sheet-protection' | 'style-fields' | 'number-format'
  sheetId: string
  payload: unknown
}
declare const journalPermitBrand: unique symbol
export interface SheetsJournalPermit {
  readonly [journalPermitBrand]: true
}
interface Permit {
  reservation: Reservation
  mutation: CapturedMutation
  journal?: SheetsJournalOperation
  token: SheetsJournalPermit
}
const nativeReservations = new WeakMap<ICommandService, Reservation>()
const journalReservations = new WeakMap<EditJournal, Reservation>()
const nativePermits = new WeakMap<IExecutionOptions, Permit>()
const journalPermits = new WeakMap<SheetsJournalPermit, Permit>()
const ownedExecutions = new WeakMap<IExecutionOptions, Permit>()
const notificationPermits = new WeakMap<IExecutionOptions, SheetsJournalPermit>()

/** Private descriptor wrappers can observe ownership, never recover execution permission. */
export function isSheetsOwnedExecution(options: unknown): boolean {
  return (
    typeof options === 'object' &&
    options !== null &&
    ownedExecutions.has(options as IExecutionOptions)
  )
}

/** Only the actual native notification options can recover its one-use permit. */
export function sheetsJournalPermit(options: unknown): SheetsJournalPermit | undefined {
  return typeof options === 'object' && options !== null
    ? notificationPermits.get(options as IExecutionOptions)
    : undefined
}

/** Every journal mutation helper enters here before its first write. */
export function assertSheetsJournalWritable(
  journal: EditJournal,
  operation?: SheetsJournalOperation,
  token?: SheetsJournalPermit,
): void {
  const reservation = journalReservations.get(journal)
  if (!reservation && !token) return
  const permit = token && journalPermits.get(token)
  if (
    !reservation?.active ||
    !reservation.current() ||
    !permit ||
    permit.reservation !== reservation ||
    !operation ||
    !permit.journal ||
    permit.journal.kind !== operation.kind ||
    permit.journal.sheetId !== operation.sheetId ||
    JSON.stringify(permit.journal.payload) !== JSON.stringify(operation.payload)
  )
    throw new Error('Workbook journal is reserved for an exact source mutation')
  journalPermits.delete(token!)
}

/**
 * Holds native and journal helper gates for a private, pre-captured sequence.
 * No owned-depth allowance: observers do not inherit mutation authorization.
 * Still requires controller quiescence and direct-store barriers before exposing
 * any editor-level reservation capability. A throwing post-commit observer leaves
 * the caller responsible for retaining an indeterminate transaction.
 */
export function reserveSheetsMutations(options: {
  commands: ICommandService
  journal: EditJournal
  unitId: string
  mutations: readonly CapturedMutation[]
  isCurrent(): boolean
  assertCurrent(): void
  /** Nest inside a transaction-owned source hold instead of taking a new one. */
  hold?: SheetsSourceHold
}): {
  execute(index: number): boolean
  executeCaptured(mutation: CapturedMutation): boolean
  journal(operation: SheetsJournalOperation, write: (token: SheetsJournalPermit) => void): void
  release(): void
} {
  options.assertCurrent()
  if (!options.isCurrent() || options.commands.disposed())
    throw new Error('Workbook source changed or was disposed before reservation')
  if (nativeReservations.has(options.commands) || journalReservations.has(options.journal))
    throw new Error('Workbook source is already reserved')
  // Retained caller aliases cannot change the authorized payload after capture.
  const capture = (input: CapturedMutation): CapturedMutation => {
    const mutation = structuredClone(input)
    if (mutation.params.unitId !== options.unitId)
      throw new Error('Captured mutation belongs to another workbook source')
    const params: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(mutation.params)) {
      if (key === 'trigger') continue
      // Each observer/handler receives fresh nested data; retaining or modifying
      // a notification argument cannot alter the pre-captured authorized payload.
      Object.defineProperty(params, key, { enumerable: true, get: () => structuredClone(value) })
    }
    // Univer itself attaches this diagnostic command label before the gate.
    Object.defineProperty(params, 'trigger', { enumerable: true, writable: true, value: undefined })
    Object.preventExtensions(params)
    return { id: mutation.id, params, type: mutation.type ?? CommandType.MUTATION }
  }
  const mutations = options.mutations.map(capture)
  const releaseActivity = reserveSheetsSourceActivity(options.journal, options.hold)
  const reservation: Reservation = {
    journal: options.journal,
    current: options.isCurrent,
    active: true,
  }
  const executionStack = () =>
    (
      options.commands as unknown as {
        _commandExecutionStack?: { id: string; params?: object }[]
      }
    )._commandExecutionStack
  const removeFrame = (command: unknown) => {
    const stack = executionStack()
    const index = stack?.indexOf(command as never) ?? -1
    if (index >= 0) stack?.splice(index, 1)
  }
  let next = 0
  let failed = false
  let gate: ReturnType<ICommandService['beforeCommandExecuted']>
  try {
    gate = options.commands.beforeCommandExecuted((command, executionOptions) => {
      const permit = executionOptions && nativePermits.get(executionOptions)
      if (
        !reservation.active ||
        !reservation.current() ||
        command.type !== permit?.mutation.type ||
        !permit ||
        permit.reservation !== reservation ||
        command.id !== permit.mutation.id ||
        command.params !== permit.mutation.params
      ) {
        // Univer only removes dispatch frames on success. Match the existing
        // calculation veto seams: discard this exact rejected frame, never pop.
        removeFrame(command)
        throw new CustomCommandExecutionError('Workbook source is reserved for an exact mutation')
      }
      // Consume before executing the handler, so synchronous reentry cannot replay it.
      nativePermits.delete(executionOptions!)
      ownedExecutions.set(executionOptions!, permit)
      if (permit.journal) {
        journalPermits.set(permit.token, permit)
        notificationPermits.set(executionOptions!, permit.token)
      }
    })
  } catch (error) {
    reservation.active = false
    releaseActivity()
    throw error
  }
  nativeReservations.set(options.commands, reservation)
  journalReservations.set(options.journal, reservation)
  const assertActive = () => {
    if (!reservation.active) throw new Error('Workbook reservation was released')
    if (failed) throw new Error('Workbook reservation failed and requires reconciliation')
    options.assertCurrent()
    if (!reservation.current() || options.commands.disposed())
      throw new Error('Workbook source changed or was disposed during reservation')
  }
  const execute = (mutation: CapturedMutation) => {
    assertActive()
    const subUnitId = mutation.params.subUnitId
    const journal: SheetsJournalOperation | undefined =
      typeof subUnitId !== 'string' || mutation.type !== CommandType.MUTATION
        ? undefined
        : mutation.id === 'sheet.mutation.set-range-values'
          ? { kind: 'cells', sheetId: subUnitId, payload: mutation.params.cellValue }
          : mutation.id === 'sheet.mutation.set-worksheet-name'
            ? { kind: 'sheet-name', sheetId: subUnitId, payload: mutation.params.name }
            : mutation.id === 'sheet.mutation.set.numfmt'
              ? {
                  kind: 'number-format',
                  sheetId: subUnitId,
                  payload: { refMap: mutation.params.refMap, values: mutation.params.values },
                }
              : undefined
    const executionOptions: IExecutionOptions = {}
    const token = Object.freeze({}) as SheetsJournalPermit
    const permit: Permit = { reservation, mutation, token, ...(journal ? { journal } : {}) }
    nativePermits.set(executionOptions, permit)
    const priorFrames = new Set(executionStack())
    try {
      const result = options.commands.syncExecuteCommand(
        mutation.id,
        mutation.params,
        executionOptions,
      )
      if (!result) failed = true
      if (result && journal && journalPermits.has(token))
        throw new Error('Native mutation committed without its journal acknowledgement')
      if (!reservation.current())
        throw new Error('Workbook source changed during mutation acknowledgement')
      return result
    } catch (error) {
      failed = true
      throw error
    } finally {
      // A handler/listener exception skips the native service's success cleanup.
      // Remove only newly pushed frames for this exact captured invocation.
      for (const frame of executionStack()?.slice() ?? [])
        if (!priorFrames.has(frame) && frame.id === mutation.id && frame.params === mutation.params)
          removeFrame(frame)
      nativePermits.delete(executionOptions)
      journalPermits.delete(token)
      notificationPermits.delete(executionOptions)
      ownedExecutions.delete(executionOptions)
    }
  }
  return {
    execute(index) {
      assertActive()
      if (index !== next || !mutations[index])
        throw new Error('Captured mutation is already used or out of order')
      next++
      return execute(mutations[index]!)
    },
    executeCaptured(mutation) {
      // Only the private scoped native-handler facade owns this closure. Capturing
      // actual derived outputs does not grant any observer an execution permit.
      if (mutation.type !== undefined && mutation.type !== CommandType.MUTATION)
        throw new Error('Only a captured derived mutation can extend a native sequence')
      return execute(capture(mutation))
    },
    journal(operation, write) {
      assertActive()
      const token = Object.freeze({}) as SheetsJournalPermit
      journalPermits.set(token, {
        reservation,
        mutation: { id: 'private.journal', params: {} },
        journal: structuredClone(operation),
        token,
      })
      try {
        write(token)
        if (journalPermits.has(token))
          throw new Error('Owned journal mutation was not acknowledged')
        assertActive()
      } catch (error) {
        failed = true
        throw error
      } finally {
        journalPermits.delete(token)
      }
    },
    release() {
      if (!reservation.active) return
      reservation.active = false
      nativeReservations.delete(options.commands)
      journalReservations.delete(options.journal)
      try {
        gate.dispose()
      } finally {
        releaseActivity()
      }
    },
  }
}
