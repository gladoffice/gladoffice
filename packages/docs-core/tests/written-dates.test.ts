// SPDX-License-Identifier: Apache-2.0
// The dates Docs writes follow the document's language, not the computer's
// (docs/spec/docs-shared-agent.md, set_header_footer; docs/spec/shell.md, Region).
import { Editor } from '@tiptap/core'
import { wordNow } from '@gladoffice/platform/wall-time'
import type { SectionInfo } from '@gladoffice/docx-engine'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { evaluateIf } from '../src/ai/field-ops'
import { formatFieldDate } from '../src/editor/date-field'
import { setHf } from '../src/ai/hf-access'
import { loadMoreOps } from '../src/ai/more-op-catalog'
import { executeOps } from '../src/ai/ops'
import { dateLang } from '../src/editor/hf-text'
import { COVER_PRESETS } from '../src/editor/cover-pages'
import { editorExtensions } from '../src/editor/extensions'
import type { HfSectionState } from '../src/editor/hf-sections'
import { selectRevisions } from '../src/ai/revision-ops'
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
  const header = (lang?: string) => {
    let edits = {}
    const state: HfSectionState = {
      sections: [{ lastBlockIndex: 0, headerRefs: {}, footerRefs: {} } as unknown as SectionInfo],
      edits: {},
      links: {},
    }
    const error = setHf(
      {
        state: () => state,
        setEdits: (next) => (edits = next),
        setLinks: () => {},
        variantOn: () => false,
        setVariant: () => {},
        lang: () => lang,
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
  // a month a language writes as a number keeps its sign, or takes the long name
  expect(formatFieldDate(date, 'MMMM d', 'ja-JP')).toBe('12月 24')
  expect(formatFieldDate(date, 'd MMM yyyy', 'bg-BG')).toBe('24 декември 2026')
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

it.each(['America/Los_Angeles', 'Europe/Berlin', 'Asia/Tokyo'])(
  "a change is before a moment by the writer's clock (%s)",
  (zone) => {
    const { TZ } = process.env
    process.env.TZ = zone
    const editor = paragraph()
    try {
      // made at 18:00Z; Word keeps the clock's time, with a Z it does not mean
      vi.setSystemTime(Date.UTC(2026, 11, 24, 18))
      const ins = editor.schema.marks.ins!.create({ author: 'A', date: wordNow() })
      editor.view.dispatch(editor.state.tr.insert(1, editor.schema.text('new', [ins])))
      const picked = (before: string) => 'entries' in selectRevisions(editor.state.doc, { before })
      expect(picked('2026-12-24T16:00:00Z')).toBe(false)
      expect(picked('2026-12-24T19:00:00Z')).toBe(true)
      // a day begins at the writer's midnight
      const day = new Date().getDate()
      expect(picked(`2026-12-${day}`)).toBe(false)
      expect(picked(`2026-12-${day + 1}`)).toBe(true)
    } finally {
      editor.destroy()
      if (TZ === undefined) delete process.env.TZ
      else process.env.TZ = TZ
    }
  },
)

it('a document mostly in East Asian letters writes its dates in its East Asian language', () => {
  const editor = paragraph()
  // Word's Chinese template, and that of a Western computer with a Chinese keyboard
  const word = { lang: 'en-US', eastAsiaLang: 'zh-CN' }
  expect(dateLang(word, editor.state.doc)).toBe('en-US')
  // a name in a Western document does not change its dates
  editor.commands.insertContent('王伟')
  expect(dateLang({ ...word, lang: 'de-DE' }, editor.state.doc)).toBe('de-DE')
  editor.commands.insertContent('签订本合同的日期')
  expect(dateLang(word, editor.state.doc)).toBe('zh-CN')
  expect(dateLang({ lang: 'ja-JP' }, editor.state.doc)).toBe('ja-JP')
  // Western files often name a Western language there
  expect(dateLang({ lang: 'de-DE', eastAsiaLang: 'en-US' }, editor.state.doc)).toBe('de-DE')
  editor.destroy()
})

it('a letter that is no code of a date picture is written as it is', () => {
  const editor = paragraph()
  const op = { op: 'insertField', target: { blockIndexes: [0] }, type: 'DATE' }
  executeOps(editor, [{ ...op, args: '\\@ "yyyy-MM-ddTHH:mm"', result: 'old' }])
  const { results } = executeOps(editor, [{ op: 'updateFields' }])
  expect(editor.getText()).toBe('Date: 2026-12-24T21:05')
  expect(results[0]!.detail).toBe('1 recomputed')
  editor.destroy()
})

it.each(['EEEE年O月A日', 'ggge年M月d日', 'TT.MM.JJJJ', 'dd-MM-jjjj'])(
  'a date picture with letters we do not know keeps the stored result (%s)',
  (picture) => {
    const editor = paragraph()
    const op = { op: 'insertField', target: { blockIndexes: [0] }, type: 'DATE' }
    const args = `\\@ "${picture}"`
    expect(executeOps(editor, [{ ...op, args }]).error).toContain('pass result')
    executeOps(editor, [{ ...op, args, result: '二〇二〇年一月二日' }])
    const { results } = executeOps(editor, [{ op: 'updateFields' }])
    expect(results[0]!.detail).toBe(
      `0 recomputed, 1 DATE/TIME field(s) keep their old text, as only Word can write their picture (${picture})`,
    )
    expect(editor.getText()).toBe('Date: 二〇二〇年一月二日')
    editor.destroy()
  },
)
