// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import { fitsFormula } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { univerDefinedNames, workbookStructureLocked } from '../univer-sync'
import type { UniverRuntime, LazyWorkbookState } from '../univer-state'
import { nameAtActiveCell, refuseTakenDefinedName } from '../workbook-names'
import { allowEditRanges, setAllowEditRanges } from '../protection-actions'
import { journalSize } from '../edit-journal'
import { inOneStep } from '../undo-batch'
import { t } from '../i18n/locale'
import type { DefinedNameRow, DefinedNameAction } from '../dialog-models'

export interface NamesProtectionDeps {
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly setPendingEdits: (count: number, place: string) => void
}

/// Defined names and sheet/workbook protection for the chrome dialogs; the App
/// controller delegates here with the values it reads at call time.
export function namesProtection(deps: NamesProtectionDeps) {
  const { univerRef, lazyWorkbookRef, setMessage, setPendingEdits } = deps
  function definedNameRows(): {
    names: DefinedNameRow[]
    sheets: { id: string; name: string }[]
    activeSheetId: string | null
  } {
    const workbook = univerRef.current?.univerAPI.getActiveWorkbook()
    const activeSheetId = workbook?.getActiveSheet()?.getSheetId() ?? null
    const sheets =
      workbook?.getSheets().map((sheet) => ({
        id: sheet.getSheetId(),
        name: sheet.getSheetName(),
      })) ?? []
    const sheetNames = new Map(sheets.map((sheet) => [sheet.id, sheet.name]))
    const names = univerDefinedNames(univerRef.current).map((defined) => {
      const localSheetId = defined.getLocalSheetId()
      const scoped = localSheetId !== undefined && localSheetId !== 'AllDefaultWorkbook'
      return {
        name: defined.getName(),
        ref: nameAtActiveCell(univerRef.current, defined.getFormulaOrRefString()),
        scopeSheetId: scoped ? localSheetId : null,
        scopeLabel: scoped ? (sheetNames.get(localSheetId) ?? localSheetId) : t('appScopeWorkbook'),
      }
    })
    return { names, sheets, activeSheetId }
  }

  function handleDefinedNameAction(action: DefinedNameAction): string | null {
    const runtime = univerRef.current
    const workbook = runtime?.univerAPI.getActiveWorkbook()
    const state = lazyWorkbookRef.current
    if (!runtime || !workbook || !state) {
      return t('appNamesNeedFile')
    }
    if (action.kind !== 'remove' && !fitsFormula(action.ref)) return t('appFormulaTooLong')
    try {
      if (action.kind === 'add') {
        refuseTakenDefinedName(runtime, state, action.name, action.sheetId ?? undefined)
        const wb = workbook as unknown as {
          newDefinedNameBuilder(): {
            load(param: Record<string, unknown>): { build(): unknown }
          }
          insertDefinedNameBuilder(param: unknown): void
        }
        wb.insertDefinedNameBuilder(
          wb
            .newDefinedNameBuilder()
            .load({
              name: action.name,
              formulaOrRefString: nameAtActiveCell(runtime, action.ref.replace(/^=/, ''), -1),
              localSheetId: action.sheetId ?? 'AllDefaultWorkbook',
            })
            .build(),
        )
      } else {
        const target = univerDefinedNames(runtime).find((defined) => {
          const localSheetId = defined.getLocalSheetId()
          const scoped = localSheetId !== undefined && localSheetId !== 'AllDefaultWorkbook'
          const scopeSheetId = scoped ? localSheetId : null
          const originalName = action.kind === 'update' ? action.originalName : action.name
          return defined.getName() === originalName && scopeSheetId === action.scopeSheetId
        })
        if (!target) return t('appNameGone')
        if (action.kind === 'remove') {
          target.delete()
        } else {
          const ref = action.ref.replace(/^=/, '')
          const shown = nameAtActiveCell(runtime, target.getFormulaOrRefString()).replace(/^=/, '')
          if (action.name === action.originalName && ref === shown) return null
          if (action.name.toLowerCase() !== action.originalName.toLowerCase())
            refuseTakenDefinedName(runtime, state, action.name, action.scopeSheetId ?? undefined)
          if (action.name !== action.originalName) target.setName(action.name)
          if (ref !== shown) target.setRef(nameAtActiveCell(runtime, ref, -1))
        }
      }
    } catch (error: unknown) {
      return error instanceof Error ? error.message : t('appNameApplyFailed')
    }
    setMessage(t('appNamesUpdated'))
    return null
  }

  /// Effective protection of the active sheet: journal override, else file
  /// state; null while unknown (still indexing) or in the demo workbook.
  function sheetProtectionEcho(): boolean | null {
    const state = lazyWorkbookRef.current
    const sheetId = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
    if (!state || !sheetId) return null
    const journaled = state.editJournal.sheetProtection.get(sheetId)
    if (journaled !== undefined) return journaled !== false
    const file = state.sheetProtections.get(sheetId)
    if (file) return file.protected
    return state.editJournal.sheets.added.has(sheetId) ? false : null
  }

  function workbookProtectionEcho(): boolean | null {
    const state = lazyWorkbookRef.current
    if (!state) return null
    return workbookStructureLocked(state)
  }

  /// The active sheet's allow-edit ranges, or an error the dialog surfaces.
  function protectedRangesSnapshot(): {
    ranges: readonly { name: string; sqref: string; hasPassword: boolean }[]
    error: string | null
  } {
    const state = lazyWorkbookRef.current
    const sheetId = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
    if (!state || !sheetId) return { ranges: [], error: t('appProtectionNeedsFile') }
    const snapshot = allowEditRanges(state, sheetId)
    return { ranges: snapshot.ranges, error: snapshot.error === null ? null : t(snapshot.error) }
  }

  function applyProtectedRanges(ranges: readonly { name: string; sqref: string }[]): string | null {
    const state = lazyWorkbookRef.current
    const runtime = univerRef.current
    const sheetId = runtime?.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
    if (!runtime || !state || !sheetId) return t('appProtectionNeedsFile')
    const refused = inOneStep(runtime, state, () => setAllowEditRanges(state, sheetId, ranges))
    if (refused !== null) return t(refused)
    setPendingEdits(journalSize(state.editJournal), `${sheetId} ranges open for editing`)
    setMessage(t('appRangesRecorded', { count: ranges.length }))
    return null
  }
  return {
    definedNameRows,
    handleDefinedNameAction,
    sheetProtectionEcho,
    workbookProtectionEcho,
    protectedRangesSnapshot,
    applyProtectedRanges,
  }
}
