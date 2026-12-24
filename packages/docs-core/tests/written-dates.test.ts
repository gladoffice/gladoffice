// SPDX-License-Identifier: Apache-2.0
// The dates Docs writes follow the document's language, not the computer's
// (docs/spec/docs-shared-agent.md, set_header_footer; docs/spec/shell.md, Region).
import { Editor } from '@tiptap/core'
import type { SectionInfo } from '@gladoffice/docx-engine'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { evaluateIf, formatFieldDate } from '../src/ai/field-ops'
import { setHf } from '../src/ai/hf-access'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { executeOps } from '../src/ai/ops'
import { COVER_PRESETS } from '../src/editor/cover-pages'
import { editorExtensions } from '../src/editor/extensions'
import type { HfSectionState } from '../src/editor/hf-sections'
import { setModuleLang } from '../src/i18n/locale'

beforeAll(() => loadMoreOps())
beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 24, 21, 5), toFake: ['Date'] })
})
afterEach(() => vi.useRealTimers())

const styles = (lang?: string) => ({ lang, list: () => [], upsert: () => null })
const paragraph = () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent({
    type: 'doc',
    content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Date: ' }] }],
  } as never)
  return editor
}

it('a header date is in the language of the document', () => {
  const header = (lang: string) => {
    let edits = {}
    const state: HfSectionState = {
      sections: [{ lastBlockIndex: 0, headerRefs: {}, footerRefs: {} } as unknown as SectionInfo],
      edits: {},
      links: {},
      parsed: { docDefaults: { lang } },
    }
    const error = setHf(
      {
        state: () => state,
        setEdits: (next) => (edits = next),
        setLinks: () => {},
        variantOn: () => false,
        setVariant: () => {},
      },
      { kind: 'header', view: 'default', text: '{DATE}|{TIME}' },
    )
    expect(error).toBeNull()
    const [value] = Object.values(edits) as { paras: { runs: { text: string }[] }[] }[]
    return value!.paras[0]!.runs.map((run) => run.text).join('')
  }
  expect(header('de-DE')).toBe('24.12.2026|21:05')
  expect(header('th-TH')).toBe('24/12/2026|21:05')
  expect(header('en-US')).toBe('12/24/2026|9:05 PM')
})

it('a date field has the month and day names of the document', () => {
  const editor = paragraph()
  const op = { op: 'insertField', target: { blockIndexes: [0] }, type: 'DATE' }
  const german = { styles: styles('de-DE') }
  executeOps(editor, [{ ...op, args: '\\@ "dddd, d. MMMM yyyy"' }], german)
  expect(editor.getText()).toBe('Date: Donnerstag, 24. Dezember 2026')
  vi.setSystemTime(new Date(2026, 9, 3))
  executeOps(editor, [{ op: 'updateFields' }], german)
  expect(editor.getText()).toBe('Date: Samstag, 3. Oktober 2026')
  editor.destroy()

  const date = new Date(2026, 11, 24)
  // beside a day the Polish month is declined, alone it is not; Chinese has a number there
  expect(formatFieldDate(date, 'd MMMM yyyy', 'pl-PL')).toBe('24 grudnia 2026')
  expect(formatFieldDate(date, 'MMMM yyyy', 'pl-PL')).toBe('grudzień 2026')
  expect(formatFieldDate(date, 'd MMMM', 'zh-CN')).toBe('24 十二月')
  expect(formatFieldDate(date, 'ddd d MMM yy', 'en-US')).toBe('Thu 24 Dec 26')
})

it('a creation or save date is asked for, not made up', () => {
  const editor = paragraph()
  const outcome = executeOps(editor, [
    { op: 'insertField', target: { blockIndexes: [0] }, type: 'CREATEDATE' },
  ])
  expect(outcome.ok).toBe(false)
  expect(outcome.error).toContain('result')
  editor.destroy()
})

it('an IF field compares text in one fixed order', () => {
  const compare = vi.spyOn(String.prototype, 'localeCompare')
  expect(evaluateIf('"ä" < "z" "yes" "no"')).toBe('yes')
  expect(compare).toHaveBeenCalledWith('z', 'en')
  compare.mockRestore()
})

it("a cover page's date is of the year its presets show", () => {
  setModuleLang('th')
  const texts = COVER_PRESETS.flatMap((preset) => preset.paras.map((para) => para.text ?? ''))
  setModuleLang('en')
  expect(texts.filter((text) => text.includes('24'))).not.toEqual([])
  for (const text of texts) if (/\p{Nd}/u.test(text)) expect(text).toContain('2026')
})
