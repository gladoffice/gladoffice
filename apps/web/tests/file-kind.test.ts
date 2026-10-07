// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  editorKinds,
  editors,
  fileKind,
  formatBytes,
  messageForError,
  supportedExtensions,
  readHashRoute,
} from '../src/file-kind'

describe('file routing', () => {
  it.each([
    ['Draft.DOCX', 'docs'],
    ['Budget.xlsx', 'sheets'],
    ['Talk.pptx', 'slides'],
    ['Notes.MD', 'markdown'],
    ['page.htm', 'html'],
    ['page.html', 'html'],
    ['Scan.PDF', 'pdf'],
  ])('routes %s to %s', (name, kind) => expect(fileKind(name)).toBe(kind))
  it('uses a supported MIME type when an extension is absent', () => {
    expect(fileKind('download', 'application/pdf')).toBe('pdf')
    expect(fileKind('download', 'text/html')).toBe('html')
  })
  it('never guesses an unsupported file is a document', () => {
    expect(fileKind('archive.zip')).toBeUndefined()
    expect(fileKind('program.exe', 'application/octet-stream')).toBeUndefined()
    expect(fileKind('')).toBeUndefined()
    for (const extension of ['xls', 'xlsm', 'csv', 'tsv', 'ods']) {
      expect(fileKind(`unported.${extension}`, 'text/plain')).toBeUndefined()
    }
  })
  it('has six independent editors and an explicit picker extension list', () => {
    expect(editorKinds).toHaveLength(6)
    for (const kind of editorKinds) expect(editors[kind].extensions.length).toBeGreaterThan(0)
    expect(supportedExtensions).toContain('.docx')
    expect(supportedExtensions).toContain('.pdf')
  })
})

describe('safe display helpers', () => {
  it('formats sizes without dropping the byte count', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1024 ** 2)).toBe('1.0 MB')
  })
  it('shows the real error rather than generic success', () => {
    expect(messageForError(new Error('Quota exceeded'))).toBe('Quota exceeded')
    expect(messageForError('Permission denied')).toBe('Permission denied')
  })
})

describe('route safety', () => {
  it('handles malformed and empty fragment routes without breaking the homepage', () => {
    expect(readHashRoute('#/%')).toBe('home')
    expect(readHashRoute('')).toBe('home')
    expect(readHashRoute('#/document-id')).toBe('document-id')
  })
})
