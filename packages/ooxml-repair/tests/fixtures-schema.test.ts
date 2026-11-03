// SPDX-License-Identifier: Apache-2.0
// The repository's xlsx, pptx and docx fixtures after the repair (the last step of every
// save) pass the ISO/IEC 29500 Transitional schema check (tools/ooxml-validate). Skips
// without xmllint. Charts and themes are outside the repair's rules: a hand-made fixture's
// incomplete chart or theme is reported only if the repair made it worse.
import { expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  newProblems,
  validateOoxml,
  xmllintAvailable,
} from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { officeKind, repairPackage } from '../src/index'

const root = path.join(__dirname, '../../..')
const files = [
  'apps/sheets/fixtures',
  'apps/sheets/tests/fixtures',
  'fixtures/blank',
  'fixtures/generated',
  'packages/pptx-artboard/tests/fixtures',
  'packages/pptx-engine/tests/fixtures',
  'packages/xlsx-wasm/tests',
].flatMap((dir) =>
  fs
    .readdirSync(path.join(root, dir))
    .filter((f) => officeKind(f))
    .map((f) => [f, path.join(root, dir, f)]),
)

it.skipIf(!xmllintAvailable()).each(files)(
  '%s passes the Office schema check after the repair',
  async (name, file) => {
    const bytes = new Uint8Array(fs.readFileSync(file))
    const before = await validateOoxml(bytes)
    const after = await validateOoxml(await repairPackage(bytes, officeKind(name)!))
    expect(newProblems(before, after)).toEqual([])
    expect(after.filter((p) => !/\/(charts|theme)\//.test(p.part))).toEqual([])
  },
  60000,
)
