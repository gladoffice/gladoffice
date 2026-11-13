// SPDX-License-Identifier: Apache-2.0
// One row of the conversion matrix (e2e/web/conversion-matrix.spec.ts): how a user makes
// the conversion, and what its output must hold. Each section (office.ts, and the
// viewers' own file) is a list of these; index.ts joins them.
import type { Page, TestInfo } from '@playwright/test'
import type { Kind } from './actions'
import type { Expect } from './checks'

export interface MatrixCase {
  /** the test's title: "<editor>: <source> → <target>" */
  name: string
  /** goes through the office converter (LibreOffice in WebAssembly): skipped without it */
  converter?: boolean
  /** takes minutes (video, Design exports): run in the full matrix only */
  slow?: boolean
  /**
   * browsers the case cannot run in, each with the reason (a limit of that test browser,
   * not of the app): the case is skipped there and the reason shows in the report
   */
  skipIn?: Partial<Record<'chromium' | 'firefox' | 'webkit', string>>
  /** a known failure another line of work fixes: the test is expected to fail until then */
  expectedFailure?: string
  /** convert the file in the app; the paths of the files written */
  run(page: Page, info: TestInfo): Promise<string[]>
  /** what each output (in order) must hold */
  expect: Expect | Expect[]
  /** the first output opens again in the app, showing `text` where given */
  reopen?: { kind: Kind; text?: string }
}
