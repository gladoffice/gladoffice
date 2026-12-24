// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Data Validation panel keeps the assistant's lengths (docs/spec/sheets-agent.md, Data
// validation), over Univer's own commands and validators.
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it } from 'vitest'
import { ICommandService, type IDataValidationRule } from '@univerjs/core'
import { DataValidationModel, DataValidatorRegistryService } from '@univerjs/data-validation'
import {
  AddSheetDataValidationCommand,
  UpdateSheetDataValidationOptionsCommand,
  UpdateSheetDataValidationSettingCommand,
} from '@univerjs/sheets-data-validation'
import { ComponentManager } from '@univerjs/ui'
import { DV_TEXT_MAX } from '@gladoffice/sheets-core/data-validation'
import { dvRuleSchema } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { DV_LIST_MAX } from '@gladoffice/xlsx-gateway/glad/dv-list'
import { installValidationLimits } from '../src/renderer/validation-limits'
import { parityWorkbook } from './parity-workbook'

const ends: (() => void)[] = []
afterEach(() => ends.splice(0).forEach((end) => end()))

const at = { unitId: 'parity-workbook', subUnitId: 'sheet-1' }

function panel() {
  const { runtime, dispose } = parityWorkbook({}, true, { validation: true })
  ends.push(dispose)
  const injector = runtime.univer.__getInjector()
  injector.add([ComponentManager])
  installValidationLimits(injector)
  const commands = injector.get(ICommandService)
  const rule = {
    uid: 'rule',
    type: 'list',
    formula1: 'a,b',
    ranges: [{ startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }],
  }
  commands.syncExecuteCommand(AddSheetDataValidationCommand.id, { ...at, rule })
  return {
    injector,
    stored: () => injector.get(DataValidationModel).getRuleById(at.unitId, at.subUnitId, 'rule')!,
    choose: (formula1: string) =>
      commands.syncExecuteCommand(UpdateSheetDataValidationSettingCommand.id, {
        ...at,
        ruleId: 'rule',
        setting: { type: 'list', formula1 },
      }),
    write: (options: Partial<IDataValidationRule>) =>
      commands.syncExecuteCommand(UpdateSheetDataValidationOptionsCommand.id, {
        ...at,
        ruleId: 'rule',
        options,
      }),
  }
}

it('a list over the limit is not stored, and Done says why; a range is no list of choices', () => {
  const { injector, stored, choose } = panel()
  const full = 'x'.repeat(DV_LIST_MAX - 2) + ',y'
  expect(choose(full)).toBe(true)
  expect(choose(`${full}z`)).toBe(false)
  expect(stored().formula1).toBe(full)
  const list = injector.get(DataValidatorRegistryService).getValidatorItem('list')!
  const says = (formula1: string) =>
    list.validatorFormula({ ...stored(), formula1 }, at.unitId, at.subUnitId)
  expect(says(`${full}z`)).toMatchObject({
    success: false,
    formula1: expect.stringContaining('255'),
  })
  expect(says(`='${'x'.repeat(300)}'!A1`).success).toBe(true)
})

it("the panel's own list counts as Excel does; one without choices or with a comma in one is not stored", () => {
  const { injector, stored, choose } = panel()
  const list = injector.get(DataValidatorRegistryService).getValidatorItem('list')!
  const says = (...choices: string[]) =>
    list.validatorFormula(
      { ...stored(), formula1: JSON.stringify(choices) },
      at.unitId,
      at.subUnitId,
    )
  expect(choose(JSON.stringify(['x'.repeat(DV_LIST_MAX - 2), 'y']))).toBe(true)
  expect(says('x'.repeat(DV_LIST_MAX - 2), 'yz').formula1).toContain('255')
  expect(says('Smith, John', 'b')).toMatchObject({
    success: false,
    formula1: expect.stringContaining('comma'),
  })
  expect(says('=b').formula1).toContain('comma')
  expect(says('b', ' =x').formula1).toContain('comma')
  expect(says().success).toBe(false)
})

it('a choice that looks like a cell of the range is a choice; a range that meets it is refused', () => {
  const { injector, stored } = panel()
  const list = injector.get(DataValidatorRegistryService).getValidatorItem('list')!
  const says = (formula1: string) =>
    list.validatorFormula({ ...stored(), formula1 }, at.unitId, at.subUnitId).success
  expect(says('["XA1"]')).toBe(true)
  expect(says('XA1')).toBe(true)
  expect(says('=A1')).toBe(false)
})

it('the panel offers no list of several choices for a cell, which Excel has not', () => {
  const { injector } = panel()
  const registry = injector.get(DataValidatorRegistryService)
  const offered = registry.getValidatorsByScope('sheet')!.map(({ id }) => id)
  expect(offered).toContain('list')
  expect(offered).not.toContain('listMultiple')
  // one that is there already is still shown and edited
  expect(registry.getValidatorItem('listMultiple')).toBeDefined()
})

it('of a message over the limit its beginning is kept, and the panel says so', () => {
  const { injector, stored, write } = panel()
  write({ showErrorMessage: true, error: 'e'.repeat(300), promptTitle: 't'.repeat(40) })
  expect(stored().error).toBe('e'.repeat(255))
  expect(stored().promptTitle).toBe('t'.repeat(32))
  const { optionsInput } = injector.get(DataValidatorRegistryService).getValidatorItem('whole')!
  const Options = injector.get(ComponentManager).get(optionsInput!) as ComponentType<
    Record<string, unknown>
  >
  const drawn = (error: string) =>
    renderToStaticMarkup(createElement(Options, { value: { error }, onChange() {} }))
  expect(drawn('e'.repeat(256))).toContain('255')
  expect(drawn('e'.repeat(255))).toBe('')
})

it("the panel's lengths are the assistant's", () => {
  const list = (length: number) =>
    dvRuleSchema.safeParse({
      kind: 'list',
      values: ['x'.repeat(200), 'y'.repeat(length - 201)],
    }).success
  expect([DV_LIST_MAX, DV_LIST_MAX + 1].map(list)).toEqual([true, false])
  const names = {
    errorTitle: 'errorTitle',
    error: 'errorMessage',
    promptTitle: 'inputTitle',
    prompt: 'inputMessage',
  } as const
  for (const [key, max] of Object.entries(DV_TEXT_MAX)) {
    const text = (length: number) =>
      dvRuleSchema.safeParse({
        kind: 'any',
        [names[key as keyof typeof names]]: 'x'.repeat(length),
      }).success
    expect([max, max + 1].map(text), key).toEqual([true, false])
  }
})
