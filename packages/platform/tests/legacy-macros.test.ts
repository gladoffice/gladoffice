// SPDX-License-Identifier: Apache-2.0
// A legacy Office file's VBA project (docs/spec/conversions.md, 11, A legacy file with macros).
import { describe, expect, it } from 'vitest'
import { hasLegacyMacros, withMacrosCaution } from '../src/compound-file'

const CFB = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
const utf16 = (text: string) => Array.from(text, (char) => [char.charCodeAt(0), 0]).flat()
const u32 = (value: number) => [
  value & 0xff,
  (value >> 8) & 0xff,
  (value >> 16) & 0xff,
  value >>> 24,
]
/** a compound file's first bytes and directory names, with `body` after them */
const compound = (names: string[], body: number[] = []) =>
  new Uint8Array([...CFB, ...new Array(504).fill(0), ...names.flatMap(utf16), ...body])
/** a ppt's VBAInfoContainer holding its VBAInfoAtom (MS-PPT 2.4.10) */
const vbaInfo = (hasMacros: number) => [
  ...[0x0f, 0x00, 0xff, 0x03, ...u32(0x14)],
  ...[0x02, 0x00, 0x00, 0x04, ...u32(0x0c)],
  ...u32(3),
  ...u32(hasMacros),
  ...u32(2),
]

describe('legacy macros', () => {
  it('hasLegacyMacros finds the VBA project of an xls, a doc and a ppt', () => {
    expect(hasLegacyMacros(compound(['Workbook', '_VBA_PROJECT_CUR', 'VBA', '_VBA_PROJECT']))).toBe(
      true,
    )
    expect(hasLegacyMacros(compound(['WordDocument', 'Macros', 'VBA', '_VBA_PROJECT']))).toBe(true)
    // a ppt keeps the project compressed inside its PowerPoint Document stream
    expect(hasLegacyMacros(compound(['PowerPoint Document'], vbaInfo(1)))).toBe(true)
  })

  it('a legacy file without macros has none', () => {
    expect(hasLegacyMacros(compound(['Workbook', 'SummaryInformation']))).toBe(false)
    // PowerPoint writes the atom in every deck; only fHasMacros says there is a project
    expect(hasLegacyMacros(compound(['PowerPoint Document'], vbaInfo(0)))).toBe(false)
    // the name in a ZIP or a text file is not a compound file's stream
    expect(hasLegacyMacros(new Uint8Array([0x50, 0x4b, 3, 4, ...utf16('_VBA_PROJECT')]))).toBe(
      false,
    )
  })

  it('withMacrosCaution gives every type the macros caution', () => {
    const formats = [
      { id: 'xls', notice: 'converter' as const },
      { id: 'xlsx', notice: 'macros' as const },
      { id: 'gladsheet' },
    ]
    expect(withMacrosCaution(formats).every((format) => format.macros === true)).toBe(true)
    expect(withMacrosCaution(formats)[0]).toMatchObject({ id: 'xls', notice: 'converter' })
  })
})
