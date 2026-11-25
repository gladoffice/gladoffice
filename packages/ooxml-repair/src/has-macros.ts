// SPDX-License-Identifier: Apache-2.0
// Whether a package holds a VBA project, without the repair code (`@gladoffice/ooxml-repair/has-macros`):
// Sheets asks it when a workbook opens, to list Save as type (docs/spec/gladsheet.md, Macros).
import { zipDirectory } from './zip'

/** Whether a package holds a VBA project (read from the zip's directory, nothing inflated). */
export const hasMacros = (bytes: Uint8Array): boolean =>
  [...zipDirectory(bytes).keys()].some((name) => /(^|\/)vbaProject\.bin$/i.test(name))
