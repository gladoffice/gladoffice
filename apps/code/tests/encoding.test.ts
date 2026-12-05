// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView } from '@codemirror/view'
import { type EditorContext, type OfficeFile } from '@gladoffice/platform'
import { encodeText } from '@gladoffice/platform/text-legacy'
import { mountEditor } from '../src/index'

function context(file?: OfficeFile, lang = 'zh'): EditorContext {
  return {
    file,
    lang,
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
}
const file = (name: string, bytes: Uint8Array): OfficeFile => ({
  id: 'f1',
  name,
  bytes,
  mimeType: 'text/plain',
  lastModified: 1,
})
const chinese = '城市和人口，东京有三千七百万人。\n这是简体中文的文本。\n'
const gbk = () => encodeText(chinese, 'gb18030', false)!

async function open(original: OfficeFile, lang = 'zh') {
  const ctx = context(original, lang)
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, ctx)
  flushSync()
  const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
  const picker = (which: 'encoding' | 'eol') =>
    host.querySelector<HTMLButtonElement>(`.code-${which}-picker`)!
  const choose = (which: 'encoding' | 'eol', group: string, value: string) => {
    picker(which).click()
    flushSync()
    const item = host.querySelector<HTMLButtonElement>(
      `.code-status-menu [data-group="${group}"] [data-value="${value}"]`,
    )!
    item.click()
    flushSync()
    return item
  }
  return { ctx, host, handle, editor, picker, choose }
}

afterEach(() => document.body.replaceChildren())

describe('encodings and line endings in Code & Text', () => {
  it('a GBK file opens readable and saves as UTF-8 by default', async () => {
    const { handle, editor, picker } = await open(file('cities.txt', gbk()))
    expect(editor.state.doc.toString()).toBe(chinese)
    // read as GBK, saved as UTF-8
    expect(picker('encoding').textContent?.trim()).toBe('GBK → UTF-8')
    expect(picker('encoding').getAttribute('aria-haspopup')).toBe('menu')
    editor.dispatch({ changes: { from: 0, insert: '新' } })
    flushSync()
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe(`新${chinese}`)
    handle.dispose()
  })

  it('Save with encoding keeps the original encoding on request', async () => {
    const { handle, editor, choose, picker, host } = await open(file('cities.txt', gbk()))
    editor.dispatch({ changes: { from: 0, insert: '新' } })
    flushSync()
    choose('encoding', 'save', 'gb18030')
    expect(picker('encoding').textContent?.trim()).toBe('GBK')
    expect([...(await handle.save()).bytes]).toEqual([
      ...encodeText(`新${chinese}`, 'gb18030', false)!,
    ])
    // a character GBK cannot hold: Save writes UTF-8 and says so
    editor.dispatch({ changes: { from: 0, insert: '😀' } })
    flushSync()
    const saved = await handle.save()
    flushSync()
    expect(new TextDecoder().decode(saved.bytes)).toBe(`😀新${chinese}`)
    expect(host.querySelector('.code-status')!.textContent).toContain('UTF-8')
    expect(host.querySelector('.code-notice')).not.toBeNull()
    handle.dispose()
  })

  it('Reopen with encoding reads the bytes again and is disabled after an edit', async () => {
    const { handle, editor, choose, picker, host, ctx } = await open(
      file('cities.txt', gbk()),
      'en',
    )
    const item = choose('encoding', 'reopen', 'big5')
    expect(item.disabled).toBe(false)
    expect(editor.state.doc.toString()).not.toBe(chinese)
    expect(picker('encoding').textContent?.trim()).toContain('Big5')
    expect(vi.mocked(ctx.onDirty).mock.calls.map(([dirty]) => dirty)).not.toContain(true)
    choose('encoding', 'reopen', 'gb18030')
    expect(editor.state.doc.toString()).toBe(chinese)
    // still unedited: the bytes go back as they were
    expect([...(await handle.save()).bytes]).toEqual([...gbk()])
    editor.dispatch({ changes: { from: 0, insert: 'x' } })
    flushSync()
    picker('encoding').click()
    flushSync()
    const reopen = host.querySelectorAll<HTMLButtonElement>(
      '.code-status-menu [data-group="reopen"] [data-value]',
    )
    expect(reopen.length).toBe(8)
    expect([...reopen].every((button) => button.disabled)).toBe(true)
    handle.dispose()
  })

  it('Reopen with encoding waits while a save encoding is unsaved', async () => {
    // Codex r12 P2: a reopen while a save of another encoding writes would let that save
    // mark the reread text saved
    const { handle, editor, choose, picker } = await open(file('cities.txt', gbk()), 'en')
    choose('encoding', 'save', 'utf-16le')
    const before = editor.state.doc.toString()
    expect(choose('encoding', 'reopen', 'big5').disabled).toBe(true)
    expect(editor.state.doc.toString()).toBe(before)
    // a disabled item leaves the menu open: closed again
    picker('encoding').click()
    flushSync()
    const saved = await handle.save()
    handle.saved!(saved, saved.revision)
    flushSync()
    // saved: the file is the UTF-16 one now, and reopening it is offered again
    expect(choose('encoding', 'reopen', 'utf-16le').disabled).toBe(false)
    handle.dispose()
  })

  it('the line-ending picker converts CRLF to LF and back', async () => {
    const { handle, choose, picker, ctx } = await open(
      file('crlf.txt', new TextEncoder().encode('one\r\ntwo\r\n')),
    )
    expect(picker('eol').textContent?.trim()).toBe('CRLF')
    choose('eol', 'eol', 'LF')
    expect(picker('eol').textContent?.trim()).toBe('LF')
    expect(ctx.onDirty).toHaveBeenCalledWith(true, expect.any(Number))
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe('one\ntwo\n')
    choose('eol', 'eol', 'CRLF')
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe('one\r\ntwo\r\n')
    handle.dispose()
  })

  it('an encoding chosen while a save writes is a change: it stays, and the file stays unsaved', async () => {
    // Codex r11 P2: back to the file's own encoding counts like any other change
    const text = 'name\n名前\n'
    const { handle, choose, picker, ctx } = await open(
      file('plain.txt', new TextEncoder().encode(text)),
      'en',
    )
    choose('encoding', 'save', 'utf-16le')
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true, 1)
    const capture = await handle.save()
    // back to UTF-8 while the shell writes the UTF-16 capture
    choose('encoding', 'save', 'utf-8')
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true, 2)
    handle.saved!(capture, capture.revision)
    flushSync()
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true, 2)
    expect(picker('encoding').textContent).not.toContain('16')
    const next = await handle.save()
    expect(next.revision).toBe(2)
    expect(new TextDecoder().decode(next.bytes)).toBe(text)
    handle.dispose()
  })

  it('an edit made while Save As converts the text is in neither the copy nor its counter', async () => {
    // Codex r11 P1.1 (snapshot first): the text is read with the counter, before the
    // converter loads
    const { handle, editor } = await open(file('n.json', new TextEncoder().encode('{"n":1}')), 'en')
    editor.dispatch({ changes: { from: 0, to: 7, insert: '{"n":2}' } })
    flushSync()
    const saving = handle.save({ format: 'yaml' })
    // while the YAML module loads
    editor.dispatch({ changes: { from: 0, to: 7, insert: '{"n":3}' } })
    flushSync()
    const copy = await saving
    expect(new TextDecoder().decode(copy.bytes).trim()).toBe('n: 2')
    expect(copy.revision).toBe(1)
    handle.dispose()
  })

  it("choosing the file's own encoding is no change: untouched text keeps its bytes", async () => {
    // Codex r15 P2.4: GB18030's four-byte 😀 (94 39 FC 36), which the encoder cannot write
    const bytes = new Uint8Array([...gbk(), 0x94, 0x39, 0xfc, 0x36])
    const original = file('cities.txt', bytes)
    const { handle, editor, choose, ctx } = await open(original)
    expect(editor.state.doc.toString()).toBe(`${chinese}😀`)
    choose('encoding', 'save', 'gb18030')
    expect(vi.mocked(ctx.onDirty).mock.calls.map(([dirty]) => dirty)).not.toContain(true)
    expect((await handle.save()).bytes).toBe(original.bytes)
    // another encoding is a change; choosing the file's own again goes back to its bytes
    choose('encoding', 'save', 'utf-8')
    expect(vi.mocked(ctx.onDirty)).toHaveBeenLastCalledWith(true, expect.any(Number))
    choose('encoding', 'save', 'gb18030')
    expect((await handle.save()).bytes).toBe(original.bytes)
    // an edit undone: the text as it came, so the bytes as they came
    editor.dispatch({ changes: { from: 0, insert: '新' } })
    flushSync()
    editor.dispatch({ changes: { from: 0, to: 1 } })
    flushSync()
    expect((await handle.save()).bytes).toBe(original.bytes)
    handle.dispose()
  })

  it('an unedited file is saved byte for byte', async () => {
    const original = file('cities.txt', gbk())
    const { handle } = await open(original)
    expect((await handle.save()).bytes).toBe(original.bytes)
    handle.dispose()
    const utf16 = file('plain.txt', encodeText('name\r\n名前\r\n', 'utf-16le', false))
    const second = await open(utf16)
    expect((await second.handle.save()).bytes).toBe(utf16.bytes)
    second.handle.dispose()
  })
})
