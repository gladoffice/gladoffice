// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, type FrameLocator } from '@playwright/test'
import { repoRoot } from '../helpers'
import { api, select } from '../sheets-nightly-helpers'
import type { At, Session } from './session'

const ENTRIES = [
  '17',
  '3.25',
  '-4',
  'apples',
  '=K3+L4',
  '=SUM(K1:K5)',
  '2026-03-04',
  '12%',
  '城市',
  '=L3&"x"',
]
// the formulas read cells beside those typed in: what a circular one shows depends on the order
// in which it was calculated
const cellAt = (pick: At['pick']) => `${'ABCDEF'[pick(6)]}${1 + pick(14)}`
const frameOf = (at: At) => at.root as FrameLocator
const focus = (at: Pick<At, 'root'>) =>
  at.root.locator('#univer-container [contenteditable="true"]').first().focus()

const range = (keys: string[]) => async (at: At) => {
  const [from, to] = [cellAt(at.pick), cellAt(at.pick)]
  await select(frameOf(at), at.pick(2) ? from : `${from}:${to}`)
  await focus(at)
  await at.page.keyboard.press(keys[at.pick(keys.length)]!)
}

export const sheets: Session = {
  kind: 'sheets',
  name: 'session.xlsx',
  bytes: () => readFileSync(resolve(repoRoot, 'fixtures/sheets/08-formulas-basic-shared.xlsx')),
  ready: (_page, root) => focus({ root }),
  edits: {
    type: [
      12,
      async (at) => {
        await select(frameOf(at), cellAt(at.pick))
        await focus(at)
        await at.page.keyboard.type(ENTRIES[at.pick(ENTRIES.length)]!)
        await at.page.keyboard.press(at.pick(2) ? 'Enter' : 'Tab')
      },
    ],
    clear: [3, range(['Delete'])],
    mark: [4, range(['Control+b', 'Control+i', 'Control+u'])],
    fill: [2, range(['Control+d'])],
    copy: [
      3,
      async (at) => {
        await range(['Control+c'])(at)
        await select(frameOf(at), cellAt(at.pick))
        await focus(at)
        await at.page.keyboard.press('Control+v')
      },
    ],
    row: [
      1,
      async (at) => {
        const row = 1 + at.pick(12)
        await api(
          frameOf(at),
          at.pick(2)
            ? `api.getActiveWorkbook().getActiveSheet().insertRowsBefore(${row}, 1)`
            : `api.getActiveWorkbook().getActiveSheet().deleteRows(${row}, 1)`,
        )
      },
    ],
  },
  // a formula has its value a moment after it is written, opened or done again
  async shows(_page, root) {
    let text = ''
    const waiting = async () => /^\S+ [bi]* {2}=/m.test((text = await read(root as FrameLocator)))
    await expect.poll(waiting, { timeout: 30_000 }).toBe(false)
    return text
  },
}

const read = (root: FrameLocator): Promise<string> =>
  api(
    root,
    `return api.getActiveWorkbook().getSheets().map((sheet) => {
        const cells = []
        for (let row = 0; row < 40; row++)
          for (let column = 0; column < 12; column++) {
            const at = sheet.getRange(row, column)
            const [value, formula] = [at.getDisplayValue(), at.getFormula()]
            const style = at.getCellStyleData() || {}
            const look = (style.bl ? "b" : "") + (style.it ? "i" : "")
            if (value !== '' || formula || look) cells.push(at.getA1Notation() + ' ' + look + ' ' + value + ' ' + formula)
          }
        return sheet.getSheetName() + '\\n' + cells.join('\\n')
      }).join('\\n')`,
  )
