// SPDX-License-Identifier: Apache-2.0
import { agentGateContract } from '../../../packages/platform/tests/agent-gate-contract'
import { workbookFixture } from './shared-agent-fixture'

agentGateContract(
  'Sheets',
  () => {
    const f = workbookFixture()
    const sheet = () => f.workbook.getSheetBySheetId('data')!
    return {
      surface: f.surface,
      person(n) {
        sheet().getRange('A5').setValue(`typed ${n}`)
        return `typed ${n}`
      },
      content: () => ['A5', 'B5'].map((address) => sheet().getRange(address).getValue()),
      edit: (n) => ({
        name: 'propose_operations',
        input: {
          summary: 'Write',
          operations: [{ op: 'setCell', sheetId: 'data', address: 'B5', value: `AI ${n}` }],
        },
      }),
      read: { name: 'read_range', input: { range: 'A1:C6' } },
      idle: {
        selection: () => sheet().getRange('C3').activate(),
        recalculation: () => f.formula.executeCalculation(),
      },
      dispose: () => f.dispose(),
    }
  },
  { names: false },
)
