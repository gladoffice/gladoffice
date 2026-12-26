// SPDX-License-Identifier: Apache-2.0
// The engine that says what a formula is (formula-parser.ts), for tests without a workbook.
import { afterAll, beforeAll } from 'vitest'
import { IDefinedNamesService } from '@univerjs/engine-formula'
import { installFormulaGuard } from '../../src/renderer/formula-guard'
import { installFormulaLexerFix } from '../../src/renderer/formula-lexer-fix'
import { fileNames, installFormulaParser } from '../../src/renderer/formula-parser'
import type { UniverRuntime } from '../../src/renderer/univer-state'
import { computeWorkbook } from './univer-formulas'

export function useEngineParser() {
  let engine: Awaited<ReturnType<typeof computeWorkbook>>
  let runtime: UniverRuntime
  beforeAll(async () => {
    engine = await computeWorkbook({ Sheet1: { cells: {} } }, ({ univer }) => {
      const univerAPI = { getActiveWorkbook: () => ({ getId: () => 'wb' }) }
      runtime = { univer, univerAPI } as unknown as UniverRuntime
      const patches = [
        installFormulaLexerFix(runtime, { current: null }),
        installFormulaParser(runtime),
      ]
      installFormulaGuard(runtime, { current: null })
      return patches
    })
  })
  afterAll(() => engine.dispose())
  return {
    get: ((id) => runtime.univer.__getInjector().get(id)) as ReturnType<
      UniverRuntime['univer']['__getInjector']
    >['get'],
    /** Defines a name as the file does. */
    name(name: string, formulaOrRefString: string) {
      const names = runtime.univer.__getInjector().get(IDefinedNamesService)
      names.registerDefinedName('wb', { id: name, name, formulaOrRefString })
      fileNames.set(name, false)
    },
  }
}
