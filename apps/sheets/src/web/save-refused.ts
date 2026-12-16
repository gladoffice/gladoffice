// SPDX-License-Identifier: Apache-2.0
import { SaveRefusedError } from '@gladoffice/platform/browser-limit'

// The canonical reader's refusal (xlsx-gateway's NonCanonicalPart) reaches the page as its
// text only: the engine worker sends a failure's message, never its class
// (tests/save-refused.test.ts holds this to the class's own text)
const REFUSED = "This workbook uses XML features GladOffice can't safely rewrite ("

/** The save's failure for the shell: a refused one offers Save As (spreadsheet.md). */
export const saveFailure = (reason: string): Error =>
  reason.startsWith(REFUSED) ? new SaveRefusedError(reason) : new Error(reason)
