// SPDX-License-Identifier: Apache-2.0
// Warning and issue codes are snake_case and listed by the module that gives them, so a
// contract snapshot can collect them (docs/spec/agent-connector.md, Op names and compatibility).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONVERT_BATCH_WARNING_CODES } from '../src/commands/convert-batch'
import { CONVERT_WARNING_CODES } from '../src/commands/convert-run'
import { CREATE_WARNING_CODES } from '../src/commands/create-run'
import { DESIGN_RUN_CODES } from '../src/commands/design-run'
import { DOCS_WARNING_CODES } from '../src/commands/docs-run'
import { LIVE_WARNING_CODES } from '../src/commands/live'
import { MCP_INSTALL_WARNING_CODES } from '../src/commands/mcp'
import { MERGE_WARNING_CODES } from '../src/commands/merge-run'
import { MUSIC_WARNING_CODES } from '../src/commands/music-run'
import { SHEET_WARNING_CODES } from '../src/commands/sheet-run'
import { SKILL_WARNING_CODES } from '../src/commands/skill'
import { SVG_WARNING_CODES } from '../src/commands/svg-run'
import { DESIGN_EXPORTS_WARNING_CODES } from '../src/exports/design'
import { OFFICE_EXPORT_WARNING_CODES } from '../src/exports/office'
import { SVG_EXPORTS_WARNING_CODES } from '../src/exports/svg'
import { AUDIO_CHECKS } from '../src/formats/audio'
import { DESIGN_SCHEMA_CODES } from '../src/formats/design'
import { DESIGN_EXPORT_WARNING_CODES } from '../src/formats/design-export'
import { DESIGN_FONT_WARNING_CODES } from '../src/formats/design-fonts'
import { VIDEO_ISSUE_CODES } from '../src/formats/design-video'
import { DOCS_CHECKS } from '../src/formats/docx-check'
import { IMAGE_FILE_WARNING_CODES } from '../src/formats/image-file'
import { MARKDOWN_WARNING_CODES } from '../src/formats/markdown'
import { MUSIC_CHECKS } from '../src/formats/music'
import { SVG_MEDIA_WARNING_CODES } from '../src/formats/svg-media'
import { VIEWER_CONVERT_WARNING_CODES } from '../src/formats/viewer-convert'
import { SHEET_CHECKS } from '../src/formats/xlsx-check'
import { XLSX_WRITE_WARNING_CODES } from '../src/formats/xlsx-write'
import { OPEN_FILE_WARNING_CODES } from '../src/open-files'
import { SETUP_WARNING_CODES } from '../src/setup'
import { EXIT_CODES } from '../src/result'

const LISTS: readonly (readonly string[])[] = [
  CONVERT_BATCH_WARNING_CODES,
  CONVERT_WARNING_CODES,
  CREATE_WARNING_CODES,
  DESIGN_RUN_CODES,
  DOCS_WARNING_CODES,
  LIVE_WARNING_CODES,
  MCP_INSTALL_WARNING_CODES,
  MERGE_WARNING_CODES,
  MUSIC_WARNING_CODES,
  SHEET_WARNING_CODES,
  SKILL_WARNING_CODES,
  SVG_WARNING_CODES,
  DESIGN_EXPORTS_WARNING_CODES,
  OFFICE_EXPORT_WARNING_CODES,
  SVG_EXPORTS_WARNING_CODES,
  DESIGN_SCHEMA_CODES,
  DESIGN_EXPORT_WARNING_CODES,
  DESIGN_FONT_WARNING_CODES,
  VIDEO_ISSUE_CODES,
  DOCS_CHECKS,
  IMAGE_FILE_WARNING_CODES,
  MARKDOWN_WARNING_CODES,
  SVG_MEDIA_WARNING_CODES,
  VIEWER_CONVERT_WARNING_CODES,
  SHEET_CHECKS,
  XLSX_WRITE_WARNING_CODES,
  OPEN_FILE_WARNING_CODES,
  SETUP_WARNING_CODES,
]
/**
 * The audio and music checkers' codes (audio-core, music-core) stay kebab-case: the music
 * library's repair files and the Music editor's names store them. A rename waits for its own
 * change with those files.
 */
const KEBAB: readonly (readonly string[])[] = [AUDIO_CHECKS, MUSIC_CHECKS]
const listed = new Set(LISTS.flat())

/** every `code: '…'` a source file under src/ writes, with its file */
function literalCodes(dir: string): [string, string][] {
  const out: [string, string][] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...literalCodes(path))
    else if (name.endsWith('.ts'))
      for (const m of readFileSync(path, 'utf8').matchAll(/\bcode: '([^']+)'/g))
        out.push([path, m[1]!])
  }
  return out
}

describe('issue codes', () => {
  it('every listed code is snake_case', () => {
    for (const code of listed) expect(code).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/)
  })

  it('one name each for the codes that had two', () => {
    for (const old of ['formula_errors', 'images_dropped', 'placeholder_left'])
      expect(listed.has(old), old).toBe(false)
    for (const kept of ['formula_error', 'pictures_dropped', 'unresolved_placeholder'])
      expect(listed.has(kept), kept).toBe(true)
    expect(VIDEO_ISSUE_CODES).toContain('motion_end_hold')
  })

  it('every literal warning or issue code in the source is in its module list', () => {
    const src = join(import.meta.dirname, '..', 'src')
    // live.ts answers the app's own refusal codes; the MCP live failure is an error, not a
    // warning. Error codes (a skipped file's, a rejected op's) are EXIT_CODES' own.
    const known = new Set([...listed, ...KEBAB.flat(), ...Object.keys(EXIT_CODES)])
    const missing = literalCodes(src).filter(
      ([file, code]) => !known.has(code) && !file.endsWith(join('mcp', 'live.ts')),
    )
    expect(missing).toEqual([])
  })
})
