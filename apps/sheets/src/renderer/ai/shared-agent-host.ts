// SPDX-License-Identifier: Apache-2.0
import {
  CellValueType,
  CommandType,
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  type ICellData,
} from '@univerjs/core'
import type { DocumentStamp, EditorOutputReservation } from '@gladoffice/platform'
import type { ApplyOutcome, ChangePlan } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { parseAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { proposeOperations, type PlanContext } from '../plan-operations'
import { applyChangePlan, beginUndoBatch, type OpExecutorContext } from '../op-executor'
import { journalSuppression, type LazyWorkbookState, type UniverRuntime } from '../univer-state'
import {
  attachVisualUndoToLastStep,
  lazyWorkbookCellReader,
  queueSparklineInstall,
  workbookStructureLocked,
} from '../univer-sync'
import { planStillMatches } from '../lazy-plan'
import {
  createEditJournal,
  recordSetRangeValues,
  journalSize,
  recordSheetProtection,
  type EditJournal,
  type JournalEntry,
} from '../edit-journal'
import { sharedFormulaResolverFor } from '../shared-formula-journal'
import { csvSheetById, serializeActiveSheetCsv } from '../csv-export'
import { mergeAttachedWorkbooks, type MergeSourcesResult } from '../merge-workbooks'
import type { WorkbookFile } from '../../shared/desktop-api'
import type { FrozenSelection, SheetsSkillDeps } from './tools'
import {
  SheetsAgentError,
  type SheetsAgentGuard,
  type SheetsAgentHost,
  type SheetsAgentInverse,
  type SheetsMixedOutcome,
} from './shared-agent'

import {
  assertSheetsSourceQuiescent,
  holdSheetsSource,
  type SheetsSourceHold,
} from './shared-agent-source-activity'
import { reserveSheetsSourceSequence } from './shared-agent-cell-sequence'
import { reserveSheetsOutput } from './shared-agent-output-reservation'
import type { SheetsJournalPermit } from './shared-agent-mutation-authority'
import { rebindFormula, type SheetNames } from './shared-agent-formulas'

import {
  selectiveFormatTargets,
  formatCommitMatches,
  captureFormatCommit,
  readFormatSnapshot,
  sameFormat,
  sameFormatValue,
  restoreFormatJournal,
  writeFormatInverse,
  type FormatInverse,
  type FormatSnapshot,
  type FormatTarget,
} from './shared-agent-formats'

interface HistoryItem {
  unitID: string
  undoMutations: unknown[]
  redoMutations: unknown[]
}
interface HistoryService {
  _undoStacks?: Map<string, HistoryItem[]>
}
type Content = Pick<ICellData, 'v' | 'f' | 'si' | 'p' | 't'>
type JournalContent = Pick<JournalEntry, 'hasValue' | 'value' | 'formula' | 'rich'> | null
interface CellInverse {
  sheetId: string
  address: string
  before: Content
  after: Content
  journalBefore: JournalContent
  journalAfter: JournalContent
}
interface PropertyInverse {
  kind: 'sheet-name' | 'sheet-protection'
  sheetId: string
  before: string | boolean
  after: string | boolean
}
interface PropertyStep {
  property: PropertyInverse
  value: string | boolean
}
interface Inverse extends SheetsAgentInverse {
  state: LazyWorkbookState
  cells: CellInverse[]
  properties: PropertyInverse[]
  formats: FormatInverse[]
  structure: string
  items: HistoryItem[]
  journalBefore: EditJournal | null
  afterRevision: string
  beforeRevision: string
  beforeSheetNames: SheetNames
  afterSheetNames: SheetNames
}
interface SelectivePlan {
  liveSheetNames: SheetNames
  planned: Map<string, { sheetId: string; address: string; value: Content }>
  plannedFormats: Map<string, FormatTarget>
  plannedProperties: Map<string, PropertyStep>
  propertySteps: PropertyStep[]
  desiredSheetNames: SheetNames
  desiredFormats: Map<string, FormatSnapshot>
}
interface SourceTargets {
  cells: { sheetId: string; address: string }[]
  formats: FormatTarget[]
  protections: string[]
  renames: boolean
}
/** JSON [sheetId, row, column] key -> [formula, shared formula id]. */
type FormulaIndex = Record<string, [string | null, string | null]>
/** Canonical pre-adoption state compared after compensation. */
interface SourceSnapshot {
  targets: SourceTargets
  cells: { grid: Content; journal: JournalContent }[]
  formats: FormatSnapshot[]
  protections: boolean[]
  names: string
  structure: string
  journal?: string
  /** Resident formulas when renames take part: an interceptor may rewrite any of them. */
  formulas: FormulaIndex | null
  undo?: HistoryItem[]
  redo?: HistoryItem[]
  marks?: number[][]
}
export interface SheetsAgentHostOptions {
  sessionId: string
  planContext(): PlanContext
  executorContext(): OpExecutorContext | null
  readers(): SheetsSkillDeps
  selection(): FrozenSelection | null
  permissions?(): { read: boolean; edit: boolean }
  /** Explicit source edits outside the command bus can invalidate queued work. */
  canStart?(): boolean
  /** Opens attached spreadsheet bytes as secondary merge sources (web bridge). */
  openForMerge?(files: { name: string; bytes: Uint8Array }[]): Promise<WorkbookFile[] | null>
}
const serialize = (value: unknown): string =>
  JSON.stringify(value, (_key, entry: unknown) =>
    entry instanceof Map ? [...entry.entries()] : entry instanceof Set ? [...entry] : entry,
  )
function content(cell: ICellData | null | undefined | void): Content {
  return structuredClone({
    v: cell?.v ?? null,
    f: cell?.f ?? null,
    si: cell?.si ?? null,
    p: cell?.p ?? null,
    t: cell?.t ?? null,
  })
}
function sameContent(a: Content, b: Content): boolean {
  // Recalculation owns cached value/type; a formula's source is its formula/rich text.
  const canonical = (cell: Content) =>
    cell.f || cell.si
      ? { f: cell.f, si: cell.si, p: cell.p }
      : {
          v: cell.v,
          p: cell.p,
          t:
            cell.t ??
            (typeof cell.v === 'number'
              ? CellValueType.NUMBER
              : typeof cell.v === 'boolean'
                ? CellValueType.BOOLEAN
                : typeof cell.v === 'string'
                  ? CellValueType.STRING
                  : null),
        }
  return serialize(canonical(a)) === serialize(canonical(b))
}
function history(runtime: UniverRuntime, unitId: string): HistoryItem[] {
  return (
    (
      runtime.univer.__getInjector().get(IUndoRedoService) as unknown as HistoryService
    )._undoStacks?.get(unitId) ?? []
  )
}

/** Preserve reference identity through name cycles; every native step stays unique. */
function planRenameSteps(liveNames: SheetNames, renames: readonly PropertyStep[]): PropertyStep[] {
  if (!renames.length) return []
  const names = new Map(liveNames)
  const occupied = new Map([...names].map(([id, name]) => [name.toLowerCase(), id]))
  if (occupied.size !== names.size)
    throw new SheetsAgentError('conflict', 'Current sheet names are not unique')
  const pending = new Map(renames.map((step) => [step.property.sheetId, step]))
  const reserved = new Set([
    ...occupied.keys(),
    ...renames.map((step) => (step.value as string).toLowerCase()),
  ])
  const steps: PropertyStep[] = []
  let temporary = 0
  const append = (step: PropertyStep) => {
    const id = step.property.sheetId
    occupied.delete(names.get(id)!.toLowerCase())
    names.set(id, step.value as string)
    occupied.set((step.value as string).toLowerCase(), id)
    steps.push(step)
  }
  while (pending.size) {
    const ready = [...pending.values()].find((step) => {
      const owner = occupied.get((step.value as string).toLowerCase())
      return owner === undefined || owner === step.property.sheetId
    })
    if (ready) {
      if (names.get(ready.property.sheetId) !== ready.value) append(ready)
      pending.delete(ready.property.sheetId)
    } else {
      // All destinations belong to another pending sheet. Free one without ever
      // exposing duplicate names to the real formula rename interceptor.
      const blocked = pending.values().next().value!
      let name: string
      do name = `_gladoffice_undo_${++temporary}`
      while (reserved.has(name.toLowerCase()))
      reserved.add(name.toLowerCase())
      append({ property: blocked.property, value: name })
    }
  }
  return steps
}

/** Actual Univer/journal adapter. No alternate workbook engine or persistence port. */
export function createSheetsAgentHost(
  options: SheetsAgentHostOptions,
): SheetsAgentHost & { dispose(): void } {
  let runtime: UniverRuntime | null = null,
    state: LazyWorkbookState | null = null
  let generation = 0,
    revision = 0,
    sequence = 0
  let journalVersion = ''
  let stop: { dispose(): void } | null = null
  const inverses = new Map<string, Inverse>()
  const outputLocks = new Set<EditorOutputReservation>()
  const track = () => {
    const ctx = options.planContext(),
      next = ctx.univerRef.current
    if (runtime !== next) {
      stop?.dispose()
      stop = null
      runtime = next
      if (runtime)
        stop = runtime.univer
          .__getInjector()
          .get(ICommandService)
          .onCommandExecuted((command, executionOptions) => {
            if (
              command.type !== CommandType.MUTATION ||
              journalSuppression.active ||
              executionOptions?.fromFormula
            )
              return
            if (
              command.id.startsWith('formula.mutation.') &&
              ![
                'formula.mutation.set-defined-name',
                'formula.mutation.remove-defined-name',
              ].includes(command.id)
            )
              return
            revision++
          })
    }
    if (state !== ctx.lazyWorkbookRef.current) {
      state = ctx.lazyWorkbookRef.current
      generation++
      revision++
    }
    return ctx
  }
  const current = (): DocumentStamp | null => {
    track()
    if (!runtime || !state || !runtime.univerAPI.getActiveWorkbook()) return null
    const serialized = serialize(state.editJournal)
    if (serialized !== journalVersion) {
      journalVersion = serialized
      revision++
    }
    return {
      sessionId: options.sessionId,
      sourceGeneration: generation,
      revision: String(revision),
    }
  }
  const required = () => {
    track()
    const ctx = options.executorContext()
    if (!ctx || !state || ctx.state !== state || ctx.runtime !== runtime)
      throw new SheetsAgentError('stale', 'The workbook was replaced')
    return ctx
  }
  const structure = (ctx: OpExecutorContext) =>
    serialize({
      sheets: ctx.workbook.getSheets().map((sheet) => sheet.getSheetId()),
      shifts: [...ctx.state.editJournal.structuralOps]
        .map(([sheet, ops]) => [
          sheet,
          ops.filter((op) =>
            [
              'insert-rows',
              'remove-rows',
              'insert-cols',
              'remove-cols',
              'move-rows',
              'merge-cells',
              'unmerge-cells',
            ].includes(op.kind),
          ),
        ])
        .filter(([, ops]) => (ops as unknown[]).length > 0),
    })
  const sheetNames = (ctx: OpExecutorContext): SheetNames =>
    new Map(ctx.workbook.getSheets().map((sheet) => [sheet.getSheetId(), sheet.getSheetName()]))
  const rebindContent = (
    ctx: OpExecutorContext,
    cell: Content,
    before: SheetNames,
    after: SheetNames,
  ): Content =>
    cell.f ? { ...cell, f: rebindFormula(cell.f, before, after, ctx.workbook.getId()) } : cell
  const readContent = (ctx: OpExecutorContext, cell: { sheetId: string; address: string }) => {
    const sheet = ctx.workbook.getSheetBySheetId(cell.sheetId)
    if (!sheet) throw new SheetsAgentError('conflict', 'A sheet used by this edit no longer exists')
    return content(sheet.getRange(cell.address).getCellDatas()[0]?.[0])
  }
  const readJournalContent = (
    ctx: OpExecutorContext,
    target: { sheetId: string; address: string },
    journal = ctx.state.editJournal,
  ): JournalContent => {
    const { row, column } = parseAddress(target.address)
    const entry = journal.cells.get(target.sheetId)?.get(`${row}:${column}`)
    return entry?.hasValue
      ? structuredClone({
          hasValue: entry.hasValue,
          value: entry.value,
          ...(entry.formula === undefined ? {} : { formula: entry.formula }),
          ...(entry.rich === undefined ? {} : { rich: entry.rich }),
        })
      : null
  }
  const rebindJournalContent = (
    ctx: OpExecutorContext,
    cell: JournalContent,
    before: SheetNames,
    after: SheetNames,
  ): JournalContent =>
    cell?.formula
      ? { ...cell, formula: rebindFormula(cell.formula, before, after, ctx.workbook.getId()) }
      : cell
  const journalStillOwned = (ctx: OpExecutorContext, cell: CellInverse) =>
    serialize(readJournalContent(ctx, cell)) === serialize(cell.journalAfter)
  const resident = (
    ctx: OpExecutorContext,
    cell: { sheetId: string; address: string },
  ): boolean => {
    if (
      ctx.state.flags.preloadComplete ||
      !ctx.state.file.sheets.some((sheet) => sheet.id === cell.sheetId)
    )
      return true
    const { row, column } = parseAddress(cell.address)
    const loaded = ctx.state.loadedRanges.get(cell.sheetId)
    if (
      loaded &&
      row >= loaded.startRow &&
      row <= loaded.endRow &&
      column >= loaded.startColumn &&
      column <= loaded.endColumn
    )
      return true
    const raw = ctx.workbook
      .getSheetBySheetId(cell.sheetId)
      ?.getRange(cell.address)
      .getCellDatas()[0]?.[0]
    return !!raw && (raw.v != null || !!raw.f || !!raw.si || !!raw.p || !!raw.s)
  }
  const formatStillOwned = (ctx: OpExecutorContext, format: FormatInverse): boolean => {
    const live = readFormatSnapshot(ctx, format)
    return sameFormat(
      { grid: resident(ctx, format) ? live.grid : format.after.grid, journal: live.journal },
      format.after,
    )
  }
  const materializeCell = async (
    ctx: OpExecutorContext,
    cell: { sheetId: string; address: string },
    guard: SheetsAgentGuard,
  ) => {
    if (ctx.state.flags.preloadComplete) return
    const { row, column } = parseAddress(cell.address)
    const loaded = ctx.state.loadedRanges.get(cell.sheetId)
    const resident =
      loaded &&
      row >= loaded.startRow &&
      row <= loaded.endRow &&
      column >= loaded.startColumn &&
      column <= loaded.endColumn
    if (!resident && ctx.state.file.sheets.some((sheet) => sheet.id === cell.sheetId)) {
      guard.assertCurrent()
      const ready = await options
        .readers()
        .ensureRangeLoaded?.(
          { startRow: row, endRow: row, startColumn: column, endColumn: column },
          cell.sheetId,
        )
      guard.assertCurrent()
      if (!ready) throw new SheetsAgentError('conflict', 'An undo target could not be loaded')
    }
  }
  const readProperty = (
    ctx: OpExecutorContext,
    property: Pick<PropertyInverse, 'kind' | 'sheetId'>,
  ): string | boolean => {
    const sheet = ctx.workbook.getSheetBySheetId(property.sheetId)
    if (!sheet) throw new SheetsAgentError('conflict', 'A sheet used by this edit no longer exists')
    return property.kind === 'sheet-name'
      ? sheet.getSheetName()
      : (ctx.state.editJournal.sheetProtection.get(property.sheetId) ??
          ctx.state.sheetProtections.get(property.sheetId)?.protected ??
          false)
  }
  const setProtection = (
    ctx: OpExecutorContext,
    sheetId: string,
    enabled: boolean,
    permit?: SheetsJournalPermit,
  ) => {
    if (options.planContext().lazyWorkbookRef.current !== ctx.state) return
    recordSheetProtection(
      ctx.state.editJournal,
      sheetId,
      enabled,
      ctx.state.sheetProtections.get(sheetId)?.protected ?? false,
      permit,
    )
    ctx.setPendingEdits(journalSize(ctx.state.editJournal))
  }
  const hostPermissions = () =>
    options.permissions?.() ?? {
      read: !!current(),
      edit: !!current() && (options.canStart?.() ?? true),
    }
  const resolveInverses = (requested: readonly SheetsAgentInverse[], ctx: OpExecutorContext) =>
    requested.map((entry) => {
      const inverse = inverses.get(entry.id)
      if (!inverse || inverse.state !== ctx.state)
        throw new SheetsAgentError('expired', 'This workbook history expired')
      return inverse
    })
  /** Loads evicted lazy targets before any synchronous plan; structure changes fail first. */
  const materializeTargets = async (
    ctx: OpExecutorContext,
    entries: readonly Inverse[],
    guard: SheetsAgentGuard,
  ) => {
    const reverse = [...entries].reverse()
    for (const entry of reverse)
      if (structure(ctx) !== entry.structure)
        throw new SheetsAgentError('conflict', 'Workbook rows or columns changed')
    const loaded = new Set<string>()
    for (const entry of reverse)
      for (const target of [...entry.formats, ...entry.cells]) {
        const key = `${target.sheetId}:${target.address}`
        if (loaded.has(key)) continue
        loaded.add(key)
        await materializeCell(ctx, target, guard)
      }
  }
  /**
   * Simulate every inverse first so overlap fails atomically, including two tools
   * from one run that touched the same cell in succession. Synchronous, no writes.
   */
  const planSelective = (
    ctx: OpExecutorContext,
    entries: readonly Inverse[],
    hold?: SheetsSourceHold,
  ): SelectivePlan => {
    const reverse = [...entries].reverse()
    const liveSheetNames = sheetNames(ctx)
    const planned = new Map<string, { sheetId: string; address: string; value: Content }>()
    const plannedJournal = new Map<string, JournalContent>()
    const plannedProperties = new Map<string, PropertyStep>()
    const plannedFormats = new Map<string, FormatTarget>()
    const plannedFormatFields = new Map<string, unknown>()
    const formatKey = (target: FormatTarget, part: string, key: string) =>
      serialize([target.sheetId, target.address, part, key])
    for (const entry of reverse) {
      if (structure(ctx) !== entry.structure)
        throw new SheetsAgentError('conflict', 'Workbook rows or columns changed')
      for (const property of entry.properties) {
        const key = serialize([property.kind, property.sheetId])
        const live = plannedProperties.get(key)?.value ?? readProperty(ctx, property)
        if (live !== property.after)
          throw new SheetsAgentError(
            'conflict',
            'A later edit changed a sheet property in this receipt',
          )
        plannedProperties.set(key, { property, value: property.before })
      }
      for (const format of entry.formats) {
        const live = readFormatSnapshot(ctx, format)
        for (const part of ['grid', 'journal'] as const) {
          for (const key of part === 'grid' ? format.keys : format.journalKeys) {
            const field = formatKey(format, part, key)
            const actual = plannedFormatFields.has(field)
              ? plannedFormatFields.get(field)
              : live[part][key]
            if (!sameFormatValue(actual, format.after[part][key]))
              throw new SheetsAgentError(
                'conflict',
                'A later edit changed a format field in this receipt',
              )
            plannedFormatFields.set(field, format.before[part][key])
          }
        }
        const key = serialize([format.sheetId, format.address])
        const prior = plannedFormats.get(key)
        plannedFormats.set(key, {
          ...format,
          keys: [...new Set([...(prior?.keys ?? []), ...format.keys])],
          journalKeys: [...new Set([...(prior?.journalKeys ?? []), ...format.journalKeys])],
        })
      }
      for (const cell of entry.cells) {
        const cellKey = `${cell.sheetId}:${cell.address}`
        const live = planned.get(cellKey)?.value ?? readContent(ctx, cell)
        if (
          !sameContent(live, rebindContent(ctx, cell.after, entry.afterSheetNames, liveSheetNames))
        )
          throw new SheetsAgentError('conflict', 'A later edit changed a cell in this receipt')
        const liveJournal = plannedJournal.has(cellKey)
          ? plannedJournal.get(cellKey)!
          : readJournalContent(ctx, cell)
        if (
          serialize(liveJournal) !==
          serialize(
            rebindJournalContent(ctx, cell.journalAfter, entry.afterSheetNames, liveSheetNames),
          )
        )
          throw new SheetsAgentError(
            'conflict',
            'A later edit changed a cell journal in this receipt',
          )
        plannedJournal.set(
          cellKey,
          rebindJournalContent(ctx, cell.journalBefore, entry.beforeSheetNames, liveSheetNames),
        )
        planned.set(cellKey, {
          sheetId: cell.sheetId,
          address: cell.address,
          value: rebindContent(ctx, cell.before, entry.beforeSheetNames, liveSheetNames),
        })
      }
    }
    const renames = [...plannedProperties.values()].filter(
      ({ property }) => property.kind === 'sheet-name',
    )
    if (renames.length) {
      try {
        assertSheetsSourceQuiescent(ctx.state.editJournal, hold)
      } catch {
        throw new SheetsAgentError('conflict', 'Workbook save or loading work is still active')
      }
      if (ctx.state.flags.preloadRunning || ctx.state.loadingKeys.size || ctx.state.recalc.running)
        throw new SheetsAgentError('conflict', 'Workbook loading or recalculation is still active')
      if (workbookStructureLocked(ctx.state))
        throw new SheetsAgentError('forbidden', 'Workbook structure is protected')
      const names = ctx.workbook
        .getSheets()
        .map((sheet) =>
          (
            renames.find(({ property }) => property.sheetId === sheet.getSheetId())?.value ??
            sheet.getSheetName()
          )
            .toString()
            .toLowerCase(),
        )
      if (new Set(names).size !== names.length)
        throw new SheetsAgentError('conflict', 'An original sheet name is already in use')
    }
    const desiredSheetNames = new Map(liveSheetNames)
    for (const { property, value } of renames)
      desiredSheetNames.set(property.sheetId, value as string)
    const propertySteps = [
      ...planRenameSteps(liveSheetNames, renames),
      ...[...plannedProperties.values()].filter(({ property }) => property.kind !== 'sheet-name'),
    ]
    const desiredFormats = new Map(
      [...plannedFormats].map(([key, format]) => [
        key,
        {
          grid: Object.fromEntries(
            format.keys.map((key) => [
              key,
              plannedFormatFields.get(formatKey(format, 'grid', key)),
            ]),
          ),
          journal: Object.fromEntries(
            format.journalKeys
              .map((key) => [key, plannedFormatFields.get(formatKey(format, 'journal', key))])
              .filter(([, value]) => value !== undefined),
          ),
        } satisfies FormatSnapshot,
      ]),
    )
    return {
      liveSheetNames,
      planned,
      plannedFormats,
      plannedProperties,
      propertySteps,
      desiredSheetNames,
      desiredFormats,
    }
  }
  /** Adopt a planned selective inverse under one held native/journal authority. */
  const applySelective = (
    ctx: OpExecutorContext,
    plan: SelectivePlan,
    guard: SheetsAgentGuard,
    progress: { attempted: boolean },
    mixed?: { hold: SheetsSourceHold },
  ) => {
    const {
      liveSheetNames,
      planned,
      plannedFormats,
      plannedProperties,
      propertySteps,
      desiredSheetNames,
      desiredFormats,
    } = plan
    const cellChecks = new Map(
      [...planned].map(([key, cell]) => [
        key,
        { target: cell, grid: readContent(ctx, cell), journal: readJournalContent(ctx, cell) },
      ]),
    )
    const formatChecks = new Map(
      [...plannedFormats].map(([key, format]) => [
        key,
        { target: format, snapshot: readFormatSnapshot(ctx, format) },
      ]),
    )
    const propertyChecks = new Map(
      [...plannedProperties].map(([key, { property }]) => [
        key,
        { target: property, value: readProperty(ctx, property) },
      ]),
    )
    let checkpointNames = sheetNames(ctx)
    const assertInverseCurrent = () => {
      guard.assertCurrent()
      if (
        [...cellChecks.values()].some(
          (cell) =>
            !sameContent(readContent(ctx, cell.target), cell.grid) ||
            serialize(readJournalContent(ctx, cell.target)) !== serialize(cell.journal),
        ) ||
        [...formatChecks.values()].some(
          (format) => !sameFormat(readFormatSnapshot(ctx, format.target), format.snapshot),
        ) ||
        [...propertyChecks.values()].some(
          (property) => readProperty(ctx, property.target) !== property.value,
        )
      )
        throw new SheetsAgentError('conflict', 'An inverse target changed during undo')
    }
    assertInverseCurrent()
    // Capture every native root before adoption; protection changes use
    // exact property-specific journal permits under this same source lease.
    const sourceLease = reserveSheetsSourceSequence(
      ctx,
      [
        ...propertySteps
          .filter(({ property }) => property.kind === 'sheet-name')
          .map(({ property, value }) => ({
            kind: 'sheet-name' as const,
            sheetId: property.sheetId,
            name: value as string,
          })),
        ...[...plannedFormats].map(([key, format]) => ({
          kind: 'cells' as const,
          ...format,
          value: { s: desiredFormats.get(key)!.grid } as ICellData,
        })),
        ...[...planned.values()].map((cell) => ({
          kind: 'cells' as const,
          ...cell,
          value: rebindContent(ctx, cell.value, liveSheetNames, desiredSheetNames),
        })),
      ],
      guard,
      mixed?.hold,
    )
    const inverseJournalHistory: { undo(): void; redo(): void }[] = []
    const beforeInverseHistory = history(ctx.runtime, ctx.workbook.getId()).at(-1)
    let inverseHistory: HistoryItem | undefined
    let priorUndoGroup: unknown[] = []
    const recordNativeHistoryGroup = () => {
      const item = history(ctx.runtime, ctx.workbook.getId()).at(-1)
      if (!item || item === beforeInverseHistory) return
      if (inverseHistory && item !== inverseHistory)
        throw new SheetsAgentError('indeterminate', 'Native inverse history unexpectedly split')
      if (inverseHistory) {
        const added = item.undoMutations.slice(priorUndoGroup.length)
        item.undoMutations.splice(0, item.undoMutations.length, ...added, ...priorUndoGroup)
      }
      inverseHistory = item
      priorUndoGroup = item.undoMutations.slice()
    }
    let commandIndex = 0
    let batch: ReturnType<typeof beginUndoBatch> | undefined
    let completed = false
    try {
      batch = beginUndoBatch(ctx.runtime)
      for (const { property, value } of propertySteps) {
        assertInverseCurrent()
        progress.attempted = true
        if (property.kind === 'sheet-name') sourceLease.execute(commandIndex++)
        else {
          const before = readProperty(ctx, property) as boolean
          sourceLease.journal(
            {
              kind: 'sheet-protection',
              sheetId: property.sheetId,
              payload: {
                desired: value as boolean,
                original: ctx.state.sheetProtections.get(property.sheetId)?.protected ?? false,
              },
            },
            (permit) => setProtection(ctx, property.sheetId, value as boolean, permit),
          )
          inverseJournalHistory.push({
            undo: () => setProtection(ctx, property.sheetId, before),
            redo: () => setProtection(ctx, property.sheetId, value as boolean),
          })
        }
        recordNativeHistoryGroup()
        guard.committed()
        propertyChecks.get(serialize([property.kind, property.sheetId]))!.value = value
        if (property.kind === 'sheet-name') {
          const nextNames = new Map(checkpointNames).set(property.sheetId, value as string)
          for (const cell of cellChecks.values()) {
            cell.grid = rebindContent(ctx, cell.grid, checkpointNames, nextNames)
            cell.journal = rebindJournalContent(ctx, cell.journal, checkpointNames, nextNames)
          }
          checkpointNames = nextNames
        }
        assertInverseCurrent()
      }
      for (const format of plannedFormats.values()) {
        assertInverseCurrent()
        const desired = desiredFormats.get(serialize([format.sheetId, format.address]))!
        progress.attempted = true
        writeFormatInverse(
          ctx,
          format,
          desired,
          {
            execute: () => sourceLease.execute(commandIndex++),
            restore: (write) =>
              sourceLease.journal(
                {
                  kind: 'style-fields',
                  sheetId: format.sheetId,
                  payload: { target: format, snapshot: desired },
                },
                write,
              ),
          },
          (step) => inverseJournalHistory.push(step),
        )
        recordNativeHistoryGroup()
        guard.committed()
        formatChecks.get(serialize([format.sheetId, format.address]))!.snapshot = desired
        assertInverseCurrent()
      }
      for (const cell of planned.values()) {
        assertInverseCurrent()
        const { row, column } = parseAddress(cell.address)
        const desired = rebindContent(ctx, cell.value, liveSheetNames, desiredSheetNames)
        const journal = createEditJournal()
        const prior = ctx.state.editJournal.cells.get(cell.sheetId)?.get(`${row}:${column}`)
        if (prior)
          journal.cells.set(cell.sheetId, new Map([[`${row}:${column}`, structuredClone(prior)]]))
        recordSetRangeValues(
          journal,
          cell.sheetId,
          { [row]: { [column]: desired } },
          sharedFormulaResolverFor(ctx.runtime, cell.sheetId),
        )
        const check = cellChecks.get(`${cell.sheetId}:${cell.address}`)!
        check.grid = desired
        check.journal = readJournalContent(ctx, cell, journal)
        progress.attempted = true
        sourceLease.execute(commandIndex++)
        recordNativeHistoryGroup()
        guard.committed()
        assertInverseCurrent()
      }
      completed = true
    } finally {
      try {
        // A failed mixed inverse is compensated and its history discarded; no
        // journal callback may outlive that discarded native item.
        if (inverseJournalHistory.length && (completed || !mixed))
          attachVisualUndoToLastStep(
            ctx.runtime,
            {
              undo: () => {
                for (const step of [...inverseJournalHistory].reverse()) step.undo()
              },
              redo: () => {
                for (const step of inverseJournalHistory) step.redo()
              },
            },
            beforeInverseHistory,
          )
      } finally {
        try {
          batch?.settle()
        } finally {
          sourceLease.release()
        }
      }
    }
  }

  // --- Mixed source/output undo: verified compensation (docs/spec/sheets-agent.md) ---
  const undoService = (ctx: OpExecutorContext) =>
    ctx.runtime.univer.__getInjector().get(IUndoRedoService) as unknown as HistoryService & {
      _redoStacks?: Map<string, HistoryItem[]>
      _updateStatus?(): void
    }
  const canonicalJournal = (journal: EditJournal) =>
    JSON.stringify(journal, (_key, entry: unknown) =>
      entry instanceof Map
        ? [...entry.entries()]
            .map(([key, value]) => [JSON.stringify(key), value] as const)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        : entry instanceof Set
          ? [...entry].map((value) => JSON.stringify(value)).sort()
          : entry,
    )
  /** Every resident formula; a rename interceptor may rewrite any of them. */
  const formulaIndex = (ctx: OpExecutorContext): FormulaIndex => {
    const formulas: FormulaIndex = {}
    for (const sheet of ctx.workbook.getSheets())
      sheet
        .getSheet()
        .getCellMatrix()
        .forValue((row, column, cell) => {
          if (cell?.f || cell?.si)
            formulas[JSON.stringify([sheet.getSheetId(), row, column])] = [
              cell.f ?? null,
              cell.si ?? null,
            ]
        })
    return formulas
  }
  /** Exact: identical index. Otherwise every captured formula equals one accepted state. */
  const formulasMatch = (
    live: FormulaIndex,
    before: FormulaIndex,
    exact: boolean,
    observed?: FormulaIndex | null,
  ) =>
    (!exact || Object.keys(live).length === Object.keys(before).length) &&
    Object.entries(before).every(
      ([key, value]) =>
        serialize(live[key] ?? null) === serialize(value) ||
        (!!observed && serialize(live[key] ?? null) === serialize(observed[key] ?? null)),
    )
  const sourceWritable = (ctx: OpExecutorContext) => {
    const planContext = options.planContext()
    return (
      planContext.lazyWorkbookRef.current === ctx.state &&
      planContext.univerRef.current === ctx.runtime &&
      ctx.runtime.univerAPI.getActiveWorkbook()?.getId() === ctx.workbook.getId() &&
      hostPermissions().edit
    )
  }
  const captureSource = (
    ctx: OpExecutorContext,
    targets: SourceTargets,
    exact: boolean,
  ): SourceSnapshot => {
    const service = undoService(ctx)
    const unit = ctx.workbook.getId()
    const undo = [...(service._undoStacks?.get(unit) ?? [])]
    return {
      targets,
      cells: targets.cells.map((target) => ({
        grid: readContent(ctx, target),
        journal: readJournalContent(ctx, target),
      })),
      formats: targets.formats.map((target) => readFormatSnapshot(ctx, target)),
      protections: targets.protections.map(
        (sheetId) => readProperty(ctx, { kind: 'sheet-protection', sheetId }) as boolean,
      ),
      names: serialize(sheetNames(ctx)),
      structure: structure(ctx),
      formulas: targets.renames ? formulaIndex(ctx) : null,
      ...(exact
        ? {
            journal: canonicalJournal(ctx.state.editJournal),
            undo,
            redo: [...(service._redoStacks?.get(unit) ?? [])],
            marks: undo.map((item) => [item.undoMutations.length, item.redoMutations.length]),
          }
        : {}),
    }
  }
  /** Exact comparison with the pre-adoption snapshot (or target-only after manual work). */
  const matchesSource = (ctx: OpExecutorContext, snapshot: SourceSnapshot, exact: boolean) => {
    try {
      const live = captureSource(ctx, snapshot.targets, exact)
      return (
        live.cells.every(
          (cell, index) =>
            sameContent(cell.grid, snapshot.cells[index]!.grid) &&
            serialize(cell.journal) === serialize(snapshot.cells[index]!.journal),
        ) &&
        live.formats.every((format, index) => sameFormat(format, snapshot.formats[index]!)) &&
        serialize(live.protections) === serialize(snapshot.protections) &&
        live.names === snapshot.names &&
        live.structure === snapshot.structure &&
        (!snapshot.formulas || formulasMatch(live.formulas!, snapshot.formulas, exact)) &&
        (!exact ||
          (live.journal === snapshot.journal &&
            snapshot.undo!.every(
              (item, index) =>
                item.undoMutations.length === snapshot.marks![index]![0] &&
                item.redoMutations.length === snapshot.marks![index]![1],
            )))
      )
    } catch {
      return false
    }
  }
  /** Every target equals its pre-adoption or last observed state: no manual edit to overwrite. */
  const withinSnapshots = (
    ctx: OpExecutorContext,
    before: SourceSnapshot,
    observed: SourceSnapshot,
  ) => {
    try {
      const live = captureSource(ctx, before.targets, false)
      const either = <T>(value: T, a: T, b: T, same: (x: T, y: T) => boolean) =>
        same(value, a) || same(value, b)
      const sameCell = (x: SourceSnapshot['cells'][number], y: SourceSnapshot['cells'][number]) =>
        sameContent(x.grid, y.grid) && serialize(x.journal) === serialize(y.journal)
      return (
        live.cells.every((cell, index) =>
          either(cell, before.cells[index]!, observed.cells[index]!, sameCell),
        ) &&
        live.formats.every((format, index) =>
          either(format, before.formats[index]!, observed.formats[index]!, sameFormat),
        ) &&
        live.protections.every(
          (value, index) =>
            value === before.protections[index] || value === observed.protections[index],
        ) &&
        (live.names === before.names || live.names === observed.names) &&
        live.structure === before.structure &&
        (!before.formulas ||
          formulasMatch(live.formulas!, before.formulas, false, observed.formulas))
      )
    } catch {
      return false
    }
  }
  const restoreTargets = (
    ctx: OpExecutorContext,
    writes: {
      renames: PropertyStep[]
      protections: { sheetId: string; value: boolean }[]
      formats: { target: FormatTarget; value: FormatSnapshot }[]
      cells: { target: { sheetId: string; address: string }; grid: Content }[]
    },
    guard: SheetsAgentGuard,
    hold: SheetsSourceHold,
  ) => {
    const { renames, protections, formats, cells } = writes
    const lease = reserveSheetsSourceSequence(
      ctx,
      [
        ...renames.map(({ property, value }) => ({
          kind: 'sheet-name' as const,
          sheetId: property.sheetId,
          name: value as string,
        })),
        ...formats.map(({ target, value }) => ({
          kind: 'cells' as const,
          sheetId: target.sheetId,
          address: target.address,
          value: { s: value.grid } as ICellData,
        })),
        ...cells.map(({ target, grid }) => ({
          kind: 'cells' as const,
          sheetId: target.sheetId,
          address: target.address,
          value: structuredClone(grid) as ICellData,
        })),
      ],
      guard,
      hold,
    )
    let index = 0
    let batch: ReturnType<typeof beginUndoBatch> | undefined
    try {
      batch = beginUndoBatch(ctx.runtime)
      for (let step = 0; step < renames.length; step++) lease.execute(index++)
      for (const { sheetId, value } of protections)
        lease.journal(
          {
            kind: 'sheet-protection',
            sheetId,
            payload: {
              desired: value,
              original: ctx.state.sheetProtections.get(sheetId)?.protected ?? false,
            },
          },
          (permit) => setProtection(ctx, sheetId, value, permit),
        )
      for (const { target, value } of formats)
        writeFormatInverse(
          ctx,
          target,
          value,
          {
            execute: () => lease.execute(index++),
            restore: (write) =>
              lease.journal(
                {
                  kind: 'style-fields',
                  sheetId: target.sheetId,
                  payload: { target, snapshot: value },
                },
                write,
              ),
          },
          () => {},
        )
      for (let step = 0; step < cells.length; step++) lease.execute(index++)
    } finally {
      try {
        batch?.settle()
      } finally {
        lease.release()
      }
    }
  }
  /** Forward writes back to the snapshot under a fresh exact lease nested in the hold. */
  const restoreSource = (
    ctx: OpExecutorContext,
    snapshot: SourceSnapshot,
    hold: SheetsSourceHold,
  ) => {
    const { targets } = snapshot
    const desiredNames = new Map(JSON.parse(snapshot.names) as [string, string][])
    const liveNames = sheetNames(ctx)
    const renames = planRenameSteps(
      liveNames,
      [...desiredNames]
        .filter(([sheetId, name]) => liveNames.get(sheetId) !== name)
        .map(([sheetId, name]) => ({
          property: { kind: 'sheet-name' as const, sheetId, before: name, after: name },
          value: name,
        })),
    )
    const protections = targets.protections
      .map((sheetId, index) => ({ sheetId, value: snapshot.protections[index]! }))
      .filter(
        ({ sheetId, value }) => readProperty(ctx, { kind: 'sheet-protection', sheetId }) !== value,
      )
    const formats = targets.formats
      .map((target, index) => ({ target, value: snapshot.formats[index]! }))
      .filter(({ target, value }) => !sameFormat(readFormatSnapshot(ctx, target), value))
    const cells = targets.cells
      .map((target, index) => ({ target, ...snapshot.cells[index]! }))
      .filter(
        ({ target, grid, journal }) =>
          !sameContent(readContent(ctx, target), grid) ||
          serialize(readJournalContent(ctx, target)) !== serialize(journal),
      )
    const guard: SheetsAgentGuard = {
      assertCurrent() {
        if (!sourceWritable(ctx))
          throw new SheetsAgentError('stale', 'The workbook source is unavailable for rollback')
      },
      committed() {},
    }
    if (renames.length || protections.length || formats.length || cells.length)
      restoreTargets(ctx, { renames, protections, formats, cells }, guard, hold)
  }
  /** Removes only this transaction's native items; exact mode restores both stacks. */
  const restoreHistory = (
    ctx: OpExecutorContext,
    snapshot: SourceSnapshot,
    ours: Set<HistoryItem>,
    exact: boolean,
  ) => {
    const service = undoService(ctx)
    const unit = ctx.workbook.getId()
    const undo = service._undoStacks?.get(unit)
    const redo = service._redoStacks?.get(unit)
    if (exact) {
      undo?.splice(0, undo.length, ...snapshot.undo!)
      redo?.splice(0, redo.length, ...snapshot.redo!)
    } else if (undo) {
      const kept = undo.filter((item) => !ours.has(item))
      undo.splice(0, undo.length, ...kept)
      // No manual history was added meanwhile: the redo stack is restored too.
      if (
        redo &&
        kept.length === snapshot.undo!.length &&
        kept.every((item, index) => item === snapshot.undo![index])
      )
        redo.splice(0, redo.length, ...snapshot.redo!)
    }
    service._updateStatus?.()
  }
  const compensate = (
    ctx: OpExecutorContext,
    before: SourceSnapshot,
    hold: SheetsSourceHold,
  ): SheetsMixedOutcome => {
    const ours = new Set<HistoryItem>()
    const remember = (baseline: Set<HistoryItem>) => {
      for (const item of history(ctx.runtime, ctx.workbook.getId()))
        if (!baseline.has(item)) ours.add(item)
    }
    // Items pushed by the failed inverse itself; no manual command could interleave.
    remember(new Set(before.undo))
    const attempt = (observed?: SourceSnapshot): SheetsMixedOutcome => {
      const unresolved = (seen?: SourceSnapshot): SheetsMixedOutcome => ({
        status: 'unresolved',
        error: new SheetsAgentError(
          'indeterminate',
          'The workbook undo could not be rolled back and requires reconciliation',
        ),
        retry: () => attempt(seen),
      })
      const observe = () => {
        try {
          return captureSource(ctx, before.targets, false)
        } catch {
          return undefined
        }
      }
      if (!hold.held) return unresolved(observed)
      if (!sourceWritable(ctx)) return unresolved(observed ?? observe())
      // After an unresolved attempt the native gate was released; never overwrite
      // a target that a manual edit has since changed.
      if (observed && !withinSnapshots(ctx, before, observed)) return unresolved(observed)
      const exact = !observed
      const baseline = new Set(history(ctx.runtime, ctx.workbook.getId()))
      try {
        restoreSource(ctx, before, hold)
      } catch {
        // Verification below is the only authority on the outcome.
      }
      remember(baseline)
      if (sourceWritable(ctx) && matchesSource(ctx, before, exact)) {
        restoreHistory(ctx, before, ours, exact)
        if (!exact || matchesSource(ctx, before, exact)) {
          hold.release()
          ctx.setPendingEdits(journalSize(ctx.state.editJournal))
          return {
            status: 'unchanged',
            error: new SheetsAgentError(
              'aborted',
              'The workbook undo failed and was rolled back; nothing changed',
            ),
          }
        }
      }
      return unresolved(observed ?? observe())
    }
    return attempt()
  }
  const commitMixed = (
    entries: readonly Inverse[],
    guard: SheetsAgentGuard,
  ): SheetsMixedOutcome => {
    const unchanged = (error: unknown): SheetsMixedOutcome => ({
      status: 'unchanged',
      error:
        error instanceof SheetsAgentError
          ? error
          : new SheetsAgentError('conflict', 'The workbook changed before undo adoption'),
    })
    let ctx: OpExecutorContext
    let hold: SheetsSourceHold
    try {
      guard.assertCurrent()
      ctx = required()
      if (entries.some((entry) => inverses.get(entry.id) !== entry || entry.state !== ctx.state))
        throw new SheetsAgentError('expired', 'This workbook history expired')
      if (ctx.state.flags.preloadRunning || ctx.state.loadingKeys.size || ctx.state.recalc.running)
        throw new SheetsAgentError('conflict', 'Workbook loading or recalculation is still active')
      try {
        hold = holdSheetsSource(ctx.state.editJournal)
      } catch {
        throw new SheetsAgentError('conflict', 'Workbook save or loading work is still active')
      }
    } catch (error) {
      return unchanged(error)
    }
    let plan: SelectivePlan
    let before: SourceSnapshot
    try {
      // Manual edits made while the host reserved its outputs conflict here.
      plan = planSelective(ctx, entries, hold)
      before = captureSource(
        ctx,
        {
          cells: [...plan.planned.values()].map(({ sheetId, address }) => ({ sheetId, address })),
          formats: [...plan.plannedFormats.values()],
          protections: [...plan.plannedProperties.values()]
            .filter(({ property }) => property.kind === 'sheet-protection')
            .map(({ property }) => property.sheetId),
          renames: plan.propertySteps.some(({ property }) => property.kind === 'sheet-name'),
        },
        true,
      )
    } catch (error) {
      hold.release()
      return unchanged(error)
    }
    const progress = { attempted: false }
    try {
      applySelective(ctx, plan, guard, progress, { hold })
    } catch (error) {
      if (!progress.attempted && matchesSource(ctx, before, true)) {
        hold.release()
        return unchanged(error)
      }
      return compensate(ctx, before, hold)
    }
    for (const entry of entries) inverses.delete(entry.id)
    ctx.setPendingEdits(journalSize(ctx.state.editJournal))
    return { status: 'committed', release: () => hold.release() }
  }
  return {
    current,
    permissions: () =>
      options.permissions?.() ?? {
        read: !!current(),
        edit: !!current() && (options.canStart?.() ?? true),
      },
    selection: options.selection,
    readers(selection, sheetId) {
      const deps = options.readers()
      const active = sheetId ?? selection?.sheetId ?? deps.getActiveSheetInfo().sheetId
      return {
        ...deps,
        getActiveSheetInfo() {
          const info = deps.getActiveSheetInfo(),
            sheet = info.sheets.find((entry) => entry.id === active)
          return {
            ...info,
            sheetId: active,
            sheetName: sheet?.name ?? info.sheetName,
            selection: selection ? `${selection.sheetId}!${selection.a1}` : undefined,
            selectionFrozen: true,
            ...(selection?.columns ? { selectionColumns: selection.columns } : {}),
          }
        },
        readCells: (addresses, id) => deps.readCells(addresses, id ?? active),
        readFormats: (addresses, id) => deps.readFormats(addresses, id ?? active),
        readSheetFeatures: (id) => deps.readSheetFeatures(id ?? active),
        ensureRangeLoaded: (range, id) => deps.ensureRangeLoaded?.(range, id ?? active) ?? true,
        aggregateRange: async (id, range) =>
          deps.aggregateRange?.(id ?? active, range) ?? {
            ok: false,
            error: 'Range aggregation is unavailable',
          },
        tracePrecedents: (id, address) => deps.tracePrecedents(id ?? active, address),
        traceDependents: (id, address) => deps.traceDependents(id ?? active, address),
        selectRange: (id, bounds) => deps.selectRange(id ?? active, bounds),
      }
    },
    propose(operations, summary, guard, committed) {
      guard.assertCurrent()
      // The old image path can fetch arbitrary remote/local resources. Attachments
      // require the shell-owned resolver before they can enter this catalog.
      if (operations.some((op) => op.op === 'add_image'))
        return {
          ok: false,
          error:
            'Image insertion requires an attached image; arbitrary paths and URLs are unavailable.',
        }
      const ctx = required()
      const planContext = options.planContext()
      return proposeOperations(
        {
          ...planContext,
          lazyPreviewRef: { current: null },
          autoApplySafePlan: async (plan: ChangePlan): Promise<ApplyOutcome> => {
            guard.assertCurrent()
            const beforeStamp = current()!
            const beforeSheetNames = sheetNames(ctx)
            let afterSheetNames = beforeSheetNames
            const beforeItems = new Set(history(ctx.runtime, ctx.workbook.getId()))
            const priorTop = history(ctx.runtime, ctx.workbook.getId()).at(-1)
            const formatTargets = selectiveFormatTargets(plan)
            const selective =
              plan.structuralChanges.every(({ op }) => op.op === 'protect_sheet') &&
              formatTargets !== null
            const journalBefore = selective ? null : structuredClone(ctx.state.editJournal)
            const formats: FormatInverse[] = []
            if (selective)
              for (const target of formatTargets!) {
                await materializeCell(ctx, target, guard)
                const before = readFormatSnapshot(ctx, target)
                formats.push({ ...target, before, after: before })
              }
            const cells: CellInverse[] = selective
              ? plan.cellChanges.map((cell) => ({
                  sheetId: cell.sheetId,
                  address: cell.address,
                  before: readContent(ctx, cell),
                  after: readContent(ctx, cell),
                  journalBefore: readJournalContent(ctx, cell),
                  journalAfter: readJournalContent(ctx, cell),
                }))
              : []
            const properties: PropertyInverse[] = selective
              ? [
                  ...new Map(
                    [
                      ...plan.sheetRenames.map((rename) => ({
                        kind: 'sheet-name' as const,
                        sheetId: rename.sheetId,
                      })),
                      ...plan.structuralChanges.flatMap(({ op }) =>
                        op.op === 'protect_sheet'
                          ? [{ kind: 'sheet-protection' as const, sheetId: op.sheetId }]
                          : [],
                      ),
                    ].map((property) => [serialize([property.kind, property.sheetId]), property]),
                  ).values(),
                ].map((property) => ({
                  ...property,
                  before: readProperty(ctx, property),
                  after: readProperty(ctx, property),
                }))
              : []
            if (
              selective &&
              !properties.length &&
              !formats.length &&
              plan.cellChanges.every((change, index) => {
                const before = cells[index]!.before
                return (
                  !before.p &&
                  !before.si &&
                  (before.f || undefined) === change.after.formula &&
                  (change.after.formula || (before.v ?? null) === change.after.value)
                )
              })
            )
              return {
                ok: true,
                notices: [
                  'The requested cells already contain these values; no changes were needed.',
                ],
              }
            const layout = structure(ctx)
            let modelAfter = selective ? null : serialize(ctx.workbook.getSnapshot())
            let outcome: ApplyOutcome | undefined
            let applyFailure: unknown
            let ownedStamp = beforeStamp
            let journalAfter = journalBefore
            let returned = false
            const applyGuard: SheetsAgentGuard = {
              assertSourceCurrent: () => guard.assertCurrent(),
              assertCurrent() {
                guard.assertCurrent()
                if (
                  cells.some(
                    (cell) =>
                      (resident(ctx, cell) && !sameContent(readContent(ctx, cell), cell.after)) ||
                      !journalStillOwned(ctx, cell),
                  ) ||
                  properties.some((property) => readProperty(ctx, property) !== property.after) ||
                  formats.some((format) => !formatStillOwned(ctx, format))
                )
                  throw new SheetsAgentError(
                    'stale',
                    'A planned target changed outside its owned commit',
                  )
              },
              committed(change) {
                guard.committed()
                ownedStamp = current()!
                if (!selective) {
                  journalAfter = structuredClone(ctx.state.editJournal)
                  modelAfter = serialize(ctx.workbook.getSnapshot())
                }
                if (change && 'address' in change) {
                  const cell = cells.find(
                    (entry) => entry.sheetId === change.sheetId && entry.address === change.address,
                  )
                  const planned = plan.cellChanges.find(
                    (entry) => entry.sheetId === change.sheetId && entry.address === change.address,
                  )
                  if (cell && planned) {
                    const actual = readContent(ctx, cell)
                    const expected = planned.after
                    const matches = expected.formula
                      ? actual.f === expected.formula
                      : !actual.f &&
                        !actual.si &&
                        !actual.p &&
                        (actual.v === expected.value ||
                          (typeof expected.value === 'boolean' &&
                            actual.t === CellValueType.BOOLEAN &&
                            actual.v === Number(expected.value)))
                    if (!matches)
                      throw new SheetsAgentError(
                        'indeterminate',
                        'A cell changed during its commit acknowledgement',
                      )
                    const journal = readJournalContent(ctx, cell)
                    const expectedJournal: JournalContent = {
                      hasValue: true,
                      value: expected.formula ? null : expected.value,
                      ...(expected.formula ? { formula: expected.formula } : {}),
                    }
                    if (serialize(journal) !== serialize(expectedJournal))
                      throw new SheetsAgentError(
                        'indeterminate',
                        'A cell journal changed during its commit acknowledgement',
                      )
                    cell.after = actual
                    cell.journalAfter = expectedJournal
                  }
                } else if (change && 'property' in change) {
                  const property = properties.find(
                    (entry) =>
                      entry.kind === change.property.kind &&
                      entry.sheetId === change.property.sheetId,
                  )
                  if (property) {
                    const actual = readProperty(ctx, property)
                    if (actual !== change.property.value)
                      throw new SheetsAgentError(
                        'indeterminate',
                        'A sheet property changed during its commit acknowledgement',
                      )
                    if (property.kind === 'sheet-name') {
                      const nextNames = new Map(afterSheetNames).set(
                        property.sheetId,
                        actual as string,
                      )
                      for (const cell of cells) {
                        const expected = rebindContent(ctx, cell.after, afterSheetNames, nextNames)
                        if (resident(ctx, cell) && !sameContent(readContent(ctx, cell), expected))
                          throw new SheetsAgentError(
                            'indeterminate',
                            'A formula changed during its rename acknowledgement',
                          )
                        const expectedJournal = rebindJournalContent(
                          ctx,
                          cell.journalAfter,
                          afterSheetNames,
                          nextNames,
                        )
                        if (serialize(readJournalContent(ctx, cell)) !== serialize(expectedJournal))
                          throw new SheetsAgentError(
                            'indeterminate',
                            'A formula journal changed during its rename acknowledgement',
                          )
                        cell.after = expected
                        cell.journalAfter = expectedJournal
                      }
                      afterSheetNames = nextNames
                    }
                    property.after = actual
                  }
                } else if (change && 'format' in change) {
                  const range = parseRange(change.format.range)
                  for (const format of formats) {
                    const { row, column } = parseAddress(format.address)
                    if (
                      format.sheetId === change.format.sheetId &&
                      row >= range.startRow &&
                      row <= range.endRow &&
                      column >= range.startColumn &&
                      column <= range.endColumn
                    ) {
                      const actual = readFormatSnapshot(ctx, format)
                      if (!formatCommitMatches(actual, change.format.patch))
                        throw new SheetsAgentError(
                          'indeterminate',
                          'A format field changed during its commit acknowledgement',
                        )
                      format.after = captureFormatCommit(actual, format.after, change.format.patch)
                    }
                  }
                }
              },
            }
            try {
              outcome = await applyChangePlan(plan, ctx, {
                agentGuard: applyGuard,
                verifyBeforeApply: () => {
                  guard.assertCurrent()
                  return planStillMatches(plan, lazyWorkbookCellReader(ctx.workbook))
                    ? null
                    : { ok: false, reason: 'The workbook cells changed after planning.' }
                },
              })
              returned = true
            } catch (error) {
              applyFailure = error
            }
            {
              current()
              let unacknowledged: boolean
              try {
                unacknowledged =
                  cells.some(
                    (cell) =>
                      (resident(ctx, cell) && !sameContent(readContent(ctx, cell), cell.after)) ||
                      !journalStillOwned(ctx, cell),
                  ) ||
                  properties.some((property) => readProperty(ctx, property) !== property.after) ||
                  formats.some((format) => !formatStillOwned(ctx, format)) ||
                  (!selective &&
                    (serialize(ctx.state.editJournal) !== serialize(journalAfter) ||
                      modelAfter !== serialize(ctx.workbook.getSnapshot())))
              } catch {
                unacknowledged = !returned || ownedStamp.revision !== beforeStamp.revision
              }
              if (ctx.state === state && ownedStamp.revision !== beforeStamp.revision) {
                const changed = cells.filter((cell) => !sameContent(cell.before, cell.after))
                const changedProperties = properties.filter(
                  (property) => property.before !== property.after,
                )
                const changedFormats = formats.filter(
                  (format) => !sameFormat(format.before, format.after),
                )
                if (
                  !selective ||
                  changed.length ||
                  changedProperties.length ||
                  changedFormats.length
                ) {
                  if (changedFormats.length)
                    attachVisualUndoToLastStep(
                      ctx.runtime,
                      {
                        undo: () => {
                          if (options.planContext().lazyWorkbookRef.current === ctx.state)
                            for (const format of changedFormats)
                              restoreFormatJournal(ctx, format, format.before)
                        },
                        redo: () => {
                          if (options.planContext().lazyWorkbookRef.current === ctx.state)
                            for (const format of changedFormats)
                              restoreFormatJournal(ctx, format, format.after)
                        },
                      },
                      priorTop,
                    )

                  const protections = changedProperties.filter(
                    (property) => property.kind === 'sheet-protection',
                  )
                  if (protections.length)
                    attachVisualUndoToLastStep(
                      ctx.runtime,
                      {
                        undo: () => {
                          for (const property of protections)
                            setProtection(ctx, property.sheetId, property.before as boolean)
                        },
                        redo: () => {
                          for (const property of protections)
                            setProtection(ctx, property.sheetId, property.after as boolean)
                        },
                      },
                      priorTop,
                    )

                  if (
                    journalBefore &&
                    journalAfter &&
                    serialize(journalBefore) !== serialize(journalAfter)
                  ) {
                    const restore = (journal: EditJournal) => {
                      if (options.planContext().lazyWorkbookRef.current !== ctx.state) return
                      Object.assign(ctx.state.editJournal, structuredClone(journal))
                      ctx.setPendingEdits(journalSize(ctx.state.editJournal))
                      if (
                        journal.sparklineAdds.length ||
                        ctx.state.editJournal.sparklineAdds.length
                      )
                        queueSparklineInstall(
                          ctx.runtime,
                          ctx.lazyWorkbookRef,
                          ctx.sparklineDisposablesRef,
                          ctx.sparklineTimerRef,
                        )
                    }
                    // Journal-only changes join the same native history item; this
                    // also makes manual Ctrl+Z restore their external store state.
                    attachVisualUndoToLastStep(
                      ctx.runtime,
                      { undo: () => restore(journalBefore), redo: () => restore(journalAfter!) },
                      priorTop,
                    )
                  }
                  const inverse: Inverse = {
                    id: `sheets-inverse-${++sequence}`,
                    undo: selective ? 'selective' : 'tail-only',
                    state: ctx.state,
                    cells: changed,
                    properties: changedProperties,
                    formats: changedFormats,
                    structure: layout,
                    items: history(ctx.runtime, ctx.workbook.getId()).filter(
                      (item) => !beforeItems.has(item),
                    ),
                    journalBefore,
                    beforeRevision: beforeStamp.revision,
                    beforeSheetNames,
                    afterSheetNames,
                    afterRevision: ownedStamp.revision,
                  }
                  inverses.set(inverse.id, inverse)
                  committed(inverse, ownedStamp)
                }
              }
              if (
                unacknowledged ||
                (ctx.state !== state && ownedStamp.revision !== beforeStamp.revision)
              )
                throw new SheetsAgentError(
                  'indeterminate',
                  'The workbook changed during an unacknowledged commit',
                )
            }
            if (!returned) throw applyFailure
            return outcome!
          },
        },
        operations,
        summary,
      )
    },
    /**
     * Data > Merge Workbooks for run attachments: the same core and journaled native
     * commands, recorded as one tail-only inverse (native undo while still on top).
     */
    ...(options.openForMerge
      ? {
          async mergeWorkbooks(
            load: () => Promise<{ name: string; bytes: Uint8Array }[]>,
            guard: SheetsAgentGuard,
            committed: (inverse: SheetsAgentInverse, after: DocumentStamp) => void,
          ): Promise<{ ok: true; result: MergeSourcesResult } | { ok: false; error: string }> {
            guard.assertCurrent()
            const ctx = required()
            const beforeStamp = current()!
            const beforeSheetNames = sheetNames(ctx)
            const beforeItems = new Set(history(ctx.runtime, ctx.workbook.getId()))
            let result: MergeSourcesResult | undefined
            let failure: unknown
            try {
              result = await mergeAttachedWorkbooks(
                {
                  runtime: ctx.runtime,
                  lazyWorkbookRef: ctx.lazyWorkbookRef,
                  setMessage: ctx.setMessage,
                },
                // The structure lock is checked first, so nothing is read when locked.
                async () => options.openForMerge!(await load()),
              )
            } catch (error) {
              failure = error
            }
            const after = current()
            if (!after || after.sourceGeneration !== beforeStamp.sourceGeneration)
              throw new SheetsAgentError(
                'indeterminate',
                'The workbook was replaced during a merge',
              )
            const items = history(ctx.runtime, ctx.workbook.getId()).filter(
              (item) => !beforeItems.has(item),
            )
            // A partial import still owns the sheets it added: record them before failing.
            if (items.length) {
              const inverse: Inverse = {
                id: `sheets-inverse-${++sequence}`,
                undo: 'tail-only',
                state: ctx.state,
                cells: [],
                properties: [],
                formats: [],
                structure: structure(ctx),
                items,
                journalBefore: null,
                beforeRevision: beforeStamp.revision,
                beforeSheetNames,
                afterSheetNames: sheetNames(ctx),
                afterRevision: after.revision,
              }
              inverses.set(inverse.id, inverse)
              committed(inverse, after)
            }
            ctx.setPendingEdits(journalSize(ctx.state.editJournal))
            guard.committed()
            return result
              ? { ok: true, result }
              : {
                  ok: false,
                  error: failure instanceof Error ? failure.message : 'The merge failed',
                }
          },
        }
      : {}),
    async undo(requested, guard) {
      guard.assertCurrent()
      const ctx = required()
      const entries = resolveInverses(requested, ctx)
      const progress = { attempted: false }
      try {
        if (entries.some((entry) => entry.undo === 'tail-only')) {
          // Preflight the complete run. Never drain manual history to reach an AI item.
          const last = entries.at(-1)!
          const items = entries.flatMap((entry) => entry.items)
          const live = history(ctx.runtime, ctx.workbook.getId())
          if (
            current()!.revision !== last.afterRevision ||
            items.length === 0 ||
            items.some((item, index) => live[live.length - items.length + index] !== item)
          )
            throw new SheetsAgentError('conflict', 'Later workbook edits prevent tail-only undo')
          for (let index = 0; index < items.length; index++) {
            guard.assertCurrent()
            ctx.runtime.univer
              .__getInjector()
              .get(IUniverInstanceService)
              .focusUnit(ctx.workbook.getId())
            guard.assertCurrent()
            progress.attempted = true
            if (!(await ctx.runtime.univerAPI.undo()))
              throw new SheetsAgentError(
                'indeterminate',
                'Native workbook undo did not acknowledge the inverse',
              )
            guard.committed()
          }
        } else {
          await materializeTargets(ctx, entries, guard)
          applySelective(ctx, planSelective(ctx, entries), guard, progress)
        }
        ctx.setPendingEdits(journalSize(ctx.state.editJournal))
        for (const entry of entries) inverses.delete(entry.id)
      } catch (error) {
        if (progress.attempted)
          throw new SheetsAgentError(
            'indeterminate',
            'Workbook undo may have committed before its acknowledgement failed',
          )
        throw error
      }
    },
    outputFile(sheetId, title) {
      let ctx: OpExecutorContext
      try {
        ctx = required()
      } catch {
        return { ok: false, error: 'The workbook is unavailable.' }
      }
      const sheet = csvSheetById(ctx.runtime, sheetId)
      if (!sheet) return { ok: false, error: 'The worksheet is not available (unknown sheetId).' }
      // A streamed sheet holds only its loaded region; never publish partial data.
      if (
        !ctx.state.flags.preloadComplete &&
        ctx.state.file.sheets.some((entry) => entry.id === sheet.getSheetId())
      )
        return {
          ok: false,
          error:
            "The workbook has not finished loading, so this sheet's data is not fully in the grid yet. Retry shortly, or copy the needed rows into a new sheet and create the document from that sheet.",
        }
      const content = serializeActiveSheetCsv(sheet, ctx.state)
      if (content === 'too-large')
        return { ok: false, error: 'The worksheet is too large to copy into a new document.' }
      const base = (title?.trim() || sheet.getSheetName()).replace(/[\\/:*?"<>|]/g, '_')
      return {
        ok: true,
        file: {
          name: `${base.slice(0, 200)}.csv`,
          mimeType: 'text/csv',
          // UTF-8 BOM, as in the existing CSV export, so spreadsheet apps detect UTF-8.
          bytes: new TextEncoder().encode(`\uFEFF${content}`),
        },
      }
    },
    async prepareMixedUndo(requested, guard) {
      guard.assertCurrent()
      const ctx = required()
      const entries = resolveInverses(requested, ctx)
      if (entries.some((entry) => entry.undo === 'tail-only'))
        throw new SheetsAgentError(
          'unsupported',
          'Undo with new documents supports only selective workbook edits',
        )
      await materializeTargets(ctx, entries, guard)
      guard.assertCurrent()
      // Early, lock-free conflict detection; adoption plans again synchronously.
      planSelective(ctx, entries)
      return { commit: (commitGuard) => commitMixed(entries, commitGuard) }
    },
    reserveOutput() {
      const reserved = reserveSheetsOutput({
        ctx: options.executorContext(),
        canStart: () => options.canStart?.() ?? true,
      })
      if (!reserved.ok) return reserved
      const lock: EditorOutputReservation = {
        release() {
          outputLocks.delete(lock)
          reserved.value.release()
        },
      }
      outputLocks.add(lock)
      return { ok: true, value: lock }
    },
    dispose() {
      for (const lock of [...outputLocks]) lock.release()
      stop?.dispose()
      stop = null
      inverses.clear()
    },
  }
}
