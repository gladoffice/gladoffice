// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, CJK line breaking.
import { describe, expect, it } from 'vitest'
import { createText } from '../../utils/factory'
import { textCss } from './bridge'

describe('text box CSS', () => {
  it('CJK text draws with strict line breaks and pretty wrapping', () => {
    const body = textCss(createText({ text: '这是一段中文正文，用来测试换行。' }))
    expect(body).toContain('line-break:strict')
    expect(body).toContain('text-wrap:pretty')
    const title = textCss(createText({ text: '年度报告', role: 'title' }))
    expect(title).toContain('text-wrap:balance')
    // Latin text and text that does not wrap keep the browser defaults
    expect(textCss(createText({ text: 'Annual report' }))).not.toContain('text-wrap')
    expect(textCss(createText({ text: '年度报告', wrap: false }))).not.toContain('line-break')
  })

  it('Korean text breaks between words, Chinese and Japanese between characters', () => {
    for (const text of ['새로운 계절의 시작', '大韓民國 헌법 제1조의 내용을 읽습니다'])
      expect(textCss(createText({ text }))).toContain('word-break:keep-all;overflow-wrap:anywhere')
    for (const text of ['这个词的韩文是 안녕', '日本語の文章です', 'Annual report'])
      expect(textCss(createText({ text }))).toContain('word-break:break-word')
  })
})
