// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyDefinedNamesState } from '@gladoffice/xlsx-gateway/gateway/xlsx-defined-names'
import { applySheetPlanToWorkbookXml } from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { applyDefinedNames, collectDefinedNamesState } from '../src/renderer/univer-sync'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'

const defined = (name: string, formula: string, scope: string) => ({
  getName: () => name,
  getFormulaOrRefString: () => formula,
  getLocalSheetId: () => scope,
})

/** the file's tabs are cover, jan, feb; `tabs` are the tabs now */
function collect(
  tabs: string[],
  names: ReturnType<typeof defined>[],
  uninstalled: LazyWorkbookState['uninstalledDefinedNames'] = new Set(),
) {
  const workbook = {
    getSheets: () => tabs.map((id) => ({ getSheetId: () => id })),
    getDefinedNames: () => names,
  }
  return collectDefinedNamesState(
    { univerAPI: { getActiveWorkbook: () => workbook } } as unknown as UniverRuntime,
    {
      file: { sheets: ['cover', 'jan', 'feb'].map((id) => ({ id })) },
      editJournal: { definedNames: { dirty: true } },
      uninstalledDefinedNames: uninstalled,
    } as unknown as LazyWorkbookState,
  )!
}

describe('sheet-scoped names after the tabs changed', () => {
  const names = [defined('Costs', 'Jan!$B$2', 'jan'), defined('Bills', 'Feb!$B$2', 'feb')]
  const scopes = (tabs: string[], list = names) =>
    collect(tabs, list).names.map(({ name, sheetIndex }) => [name, sheetIndex])

  it('are saved with the position of their sheet in the final tab order', () => {
    expect(scopes(['cover', 'jan', 'feb'])).toEqual([
      ['Costs', 1],
      ['Bills', 2],
    ])
    expect(scopes(['new', 'cover', 'jan', 'feb'])).toEqual([
      ['Costs', 2],
      ['Bills', 3],
    ])
    expect(scopes(['feb', 'jan'])).toEqual([
      ['Costs', 1],
      ['Bills', 0],
    ])
  })

  it('go with their deleted sheet, and may be scoped to an added one', () => {
    expect(scopes(['cover', 'feb'])).toEqual([['Bills', 1]])
    expect(scopes(['cover', 'new', 'jan', 'feb'], [defined('Mine', 'New!$A$1', 'new')])).toEqual([
      ['Mine', 1],
    ])
  })
})

describe('a name two tabs both scope to themselves', () => {
  /** the editor holds one definition of a name: the second insert throws */
  function uninstalled() {
    const held = new Set<string>()
    const workbook = {
      newDefinedNameBuilder: () => ({ load: (param: unknown) => ({ build: () => param }) }),
      insertDefinedNameBuilder({ name }: { name: string }) {
        if (held.has(name)) throw new Error('taken')
        held.add(name)
      },
    }
    const state = { uninstalledDefinedNames: new Set() } as unknown as LazyWorkbookState
    applyDefinedNames(
      { univerAPI: { getActiveWorkbook: () => workbook } } as unknown as UniverRuntime,
      {
        definedNames: [
          { name: 'Costs', formula: 'Jan!$B$2', sheetIndex: 1 },
          { name: 'Costs', formula: 'Feb!$B$2', sheetIndex: 2 },
        ],
        sheets: ['cover', 'jan', 'feb'].map((id) => ({ id })),
      } as never,
      state,
    )
    return state.uninstalledDefinedNames
  }
  const saved = (tabs: string[], names: string) =>
    applyDefinedNamesState(
      `<workbook><sheets/><definedNames>${names}</definedNames></workbook>`,
      collect(tabs, [defined('Costs', 'Jan!$B$3', 'jan')], uninstalled()),
    ).match(/<definedName .*?<\/definedName>/g)

  it('saves the tab the editor holds and keeps the other tab, as the file has it', () => {
    expect(
      saved(
        ['cover', 'jan', 'feb'],
        '<definedName name="Costs" localSheetId="1">Jan!$B$2</definedName>' +
          '<definedName name="Costs" localSheetId="2">Feb!$B$2</definedName>',
      ),
    ).toEqual([
      '<definedName name="Costs" localSheetId="2">Feb!$B$2</definedName>',
      '<definedName name="Costs" localSheetId="1">Jan!$B$3</definedName>',
    ])
  })

  it('keeps the other tab at its position in the final tab order', () => {
    // the sheet plan has renumbered the file's names by then
    expect(
      saved(
        ['feb', 'jan'],
        '<definedName name="Costs" localSheetId="1">Jan!$B$2</definedName>' +
          '<definedName name="Costs" localSheetId="0">Feb!$B$2</definedName>',
      ),
    ).toEqual([
      '<definedName name="Costs" localSheetId="0">Feb!$B$2</definedName>',
      '<definedName name="Costs" localSheetId="1">Jan!$B$3</definedName>',
    ])
    expect(
      saved(['jan'], '<definedName name="Costs" localSheetId="0">Jan!$B$2</definedName>'),
    ).toEqual(['<definedName name="Costs" localSheetId="0">Jan!$B$3</definedName>'])
  })
})

describe('the window of a workbook whose tabs changed', () => {
  const workbook = (views: string) =>
    `<workbook><bookViews>${views}</bookViews><sheets>` +
    ['Cover', 'Jan', 'Feb']
      .map((name, i) => `<sheet name="${name}" sheetId="${i + 1}"/>`)
      .join('') +
    '</sheets></workbook>'
  const views = (xml: string) => xml.match(/<workbookView[^>]*>/g)

  it('every view keeps its active tab and its first tab in the bar', () => {
    const xml = workbook(
      '<workbookView firstSheet="1" activeTab="2"/><workbookView firstSheet="2" activeTab="0"/>',
    )
    const plan = { renames: [], additions: [], removals: ['Cover'], order: ['Jan', 'Feb'] }
    expect(views(applySheetPlanToWorkbookXml(xml, plan, []))).toEqual([
      '<workbookView firstSheet="0" activeTab="1"/>',
      '<workbookView firstSheet="1" activeTab="0"/>',
    ])
  })
})
