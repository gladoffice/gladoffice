// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { run, tempDir, writeMinimalPdf } from './helpers'

// the editor's PDF without a browser: the test checks what render asks the editor for
const officePdf = vi.hoisted(() => vi.fn())
vi.mock('../src/exports/office', () => ({ officePdf }))

describe('render --markup (docs/spec/docs-pdf-export.md, Markup)', () => {
  it("render passes --markup to a Word file's PDF and refuses it elsewhere", async () => {
    const dir = tempDir()
    const pdf = readFileSync(writeMinimalPdf(join(dir, 'page.pdf')))
    officePdf.mockResolvedValue({ bytes: pdf, notes: [] })
    const docx = join(dir, 'report.docx')
    writeFileSync(docx, 'PK')
    const out = join(dir, 'shots')

    expect((await run(['render', docx, '--out', out, '--markup', 'none', '--json'])).code).toBe(0)
    expect(officePdf.mock.lastCall?.[2]).toEqual({ markup: 'none' })
    expect((await run(['render', docx, '--out', out, '--json'])).code).toBe(0)
    expect(officePdf.mock.lastCall?.[2]).toEqual({ markup: 'all' })

    const calls = officePdf.mock.calls.length
    const wrong = await run(['render', docx, '--out', out, '--markup', 'some', '--json'])
    expect(wrong.code).toBe(1)
    expect(wrong.json().message).toContain('--markup some')
    const book = join(dir, 'book.xlsx')
    writeFileSync(book, 'PK')
    const sheet = await run(['render', book, '--out', out, '--markup', 'none', '--json'])
    expect(sheet.code).toBe(1)
    expect(sheet.json().message).toContain('a .docx takes all or none')
    expect(officePdf.mock.calls.length).toBe(calls)
  }, 180_000)
})
