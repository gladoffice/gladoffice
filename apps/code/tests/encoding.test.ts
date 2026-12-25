// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView } from '@codemirror/view'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { TEXT_ENCODINGS } from '@gladoffice/platform/text'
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
    onSaveAsFirst: vi.fn(),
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

  it('the status menus move with the arrows and give the focus back to their button', async () => {
    const { host, handle, picker } = await open(file('cities.txt', gbk()))
    const press = (key: string) => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      )
      flushSync()
    }
    const focused = () => (document.activeElement as HTMLElement).dataset.value
    const menu = () => host.querySelector('.code-status-menu')
    picker('eol').focus()
    picker('eol').click()
    flushSync()
    expect(focused()).toBe('LF')
    press('ArrowDown')
    expect(focused()).toBe('CRLF')
    press('Escape')
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(picker('eol'))
    // the arrows go on from one group of encodings to the next
    picker('encoding').click()
    flushSync()
    press('End')
    expect(document.activeElement!.closest('[data-group]')).toHaveProperty('dataset.group', 'save')
    press('Tab')
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(picker('encoding'))
    // a pick, too
    picker('eol').click()
    flushSync()
    ;(document.activeElement as HTMLElement).click()
    flushSync()
    expect(document.activeElement).toBe(picker('eol'))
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
    expect(host.querySelector('.code-notice')).toBeNull()
    handle.dispose()
  })

  it('a Save in an encoding that cannot hold a character is refused and writes nothing', async () => {
    const western = 'Café crème, déjà vu.\n'
    const { handle, editor, choose, picker, host } = await open(
      file('notes.txt', encodeText(western, 'windows-1252', false)!),
      'en',
    )
    choose('encoding', 'save', 'windows-1252')
    // Windows-1252 has no emoji
    editor.dispatch({ changes: { from: 0, insert: '😀' } })
    flushSync()
    await expect(handle.save()).rejects.toThrow(/Not saved: .*Windows-1252/)
    flushSync()
    expect(host.querySelector('.code-notice')!.textContent).toContain('Not saved')
    // the encoding stays the one chosen: nothing switched to UTF-8 behind the user's back
    expect(picker('encoding').textContent?.trim()).toBe('Western')
    expect(host.querySelector('.code-notice')!.textContent).toContain('Not saved')
    // choosing an encoding that holds it saves, and the notice goes
    choose('encoding', 'save', 'utf-8')
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe(`😀${western}`)
    flushSync()
    expect(host.querySelector('.code-notice')).toBeNull()
    handle.dispose()
  })

  it('text the chosen encoding cannot hold is in a UTF-8 recovery copy, which keeps the choice', async () => {
    const western = 'Café crème, déjà vu.\n'
    const { handle, editor, choose } = await open(
      file('notes.txt', encodeText(western, 'windows-1252', false)!),
      'en',
    )
    choose('encoding', 'save', 'windows-1252')
    editor.dispatch({ changes: { from: 0, insert: '😀' } })
    flushSync()
    const copy = await handle.save({ background: true })
    handle.dispose()
    // restored, the first Save asks where: the file is in another encoding
    expect(copy).toMatchObject({ id: 'f1', name: 'notes.txt', saveAsFirst: true })
    const restored = await open(copy, 'en')
    expect(restored.editor.state.doc.toString()).toBe(`😀${western}`)
    expect(restored.picker('encoding').textContent?.trim()).toBe('UTF-8 → Western')
    // as in the tab that was lost, Save writes the chosen encoding or nothing
    await expect(restored.handle.save()).rejects.toThrow(/Not saved: .*Windows-1252/)
    expect((await restored.handle.save({ background: true })).bytes).toEqual(copy.bytes)
    restored.editor.dispatch({ changes: { from: 0, to: 2 } })
    flushSync()
    const saved = await restored.handle.save()
    expect([...saved.bytes]).toEqual([...encodeText(western, 'windows-1252', false)!])
    expect(saved.mimeType).toBe('text/plain;x-save-encoding=windows-1252')
    restored.handle.dispose()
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
    expect(ctx.onDirty).not.toHaveBeenCalledWith(true)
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
    expect(reopen.length).toBe(TEXT_ENCODINGS.length)
    expect([...reopen].every((button) => button.disabled)).toBe(true)
    handle.dispose()
  })

  it('a file with a byte that is not UTF-8 says so, and its first Save asks where', async () => {
    const start = [...new TextEncoder().encode(`${'naïve café, 東京\n'.repeat(3)}error `)]
    const bytes = Uint8Array.of(...start, 0xe9, 0x0a)
    for (const damaged of [bytes, Uint8Array.of(0xef, 0xbb, 0xbf, ...bytes)]) {
      const { ctx, host, handle, choose } = await open(file('server.log', damaged), 'en')
      const notice = () => host.querySelector('.code-notice')?.textContent
      expect(notice()).toBe(
        'Some bytes are not UTF-8 text and show as \uFFFD. The first Save asks where, so the original stays as it is.',
      )
      expect(ctx.onSaveAsFirst).toHaveBeenCalledOnce()
      // read in an encoding that has a character for every byte, nothing is lost
      choose('encoding', 'reopen', 'windows-1252')
      expect(notice()).toBeUndefined()
      // unedited, the bytes go back as they were
      expect((await handle.save()).bytes).toEqual(damaged)
      handle.dispose()
      host.remove()
    }
    // U+FFFD written in the file itself is a character like any other
    const whole = await open(file('a.txt', new TextEncoder().encode('a\uFFFDb')), 'en')
    expect(whole.ctx.onSaveAsFirst).not.toHaveBeenCalled()
    expect(whole.host.querySelector('.code-notice')).toBeNull()
    whole.handle.dispose()
  })

  it('the line-ending picker converts CRLF to LF and back', async () => {
    const { handle, choose, picker, ctx } = await open(
      file('crlf.txt', new TextEncoder().encode('one\r\ntwo\r\n')),
    )
    expect(picker('eol').textContent?.trim()).toBe('CRLF')
    choose('eol', 'eol', 'LF')
    expect(picker('eol').textContent?.trim()).toBe('LF')
    expect(ctx.onDirty).toHaveBeenCalledWith(true)
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe('one\ntwo\n')
    choose('eol', 'eol', 'CRLF')
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe('one\r\ntwo\r\n')
    handle.dispose()
  })

  it('pasting LF text into a CRLF file inserts CRLF lines', async () => {
    const crlf = await open(file('build.bat', new TextEncoder().encode('one\r\ntwo\r\n')), 'en')
    crlf.editor.dispatch(crlf.editor.state.replaceSelection('x\ny\n'), { userEvent: 'input.paste' })
    flushSync()
    expect(crlf.editor.state.doc.lines).toBe(5)
    expect(new TextDecoder().decode((await crlf.handle.save()).bytes)).toBe(
      'x\r\ny\r\none\r\ntwo\r\n',
    )
    crlf.handle.dispose()
    // and CRLF text pasted into an LF file takes LF
    const lf = await open(file('notes.txt', new TextEncoder().encode('one\ntwo\n')), 'en')
    lf.editor.dispatch(lf.editor.state.replaceSelection('x\r\ny\r\n'), {
      userEvent: 'input.paste',
    })
    flushSync()
    expect(lf.editor.state.doc.lines).toBe(5)
    expect(new TextDecoder().decode((await lf.handle.save()).bytes)).toBe('x\ny\none\ntwo\n')
    lf.handle.dispose()
  })

  it('a file with one CRLF line among LF lines opens as LF lines', async () => {
    const bytes = new TextEncoder().encode('one\ntwo\r\nthree\nfour\n')
    const { handle, editor, picker } = await open(file('app.log', bytes), 'en')
    expect(picker('eol').textContent?.trim()).toBe('LF')
    expect(editor.state.doc.lines).toBe(5)
    expect(editor.state.doc.line(3).text).toBe('three')
    // unedited, the bytes go back as they were; the first edit writes LF throughout
    expect((await handle.save()).bytes).toEqual(bytes)
    editor.dispatch({ changes: { from: 0, insert: 'zero\n' } })
    flushSync()
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe(
      'zero\none\ntwo\nthree\nfour\n',
    )
    handle.dispose()
    // the other way round: mostly CRLF stays CRLF, its LF lines are lines too
    const windows = await open(file('a.txt', new TextEncoder().encode('a\r\nb\nc\r\n')), 'en')
    expect(windows.picker('eol').textContent?.trim()).toBe('CRLF')
    expect(windows.editor.state.doc.lines).toBe(4)
    windows.handle.dispose()
  })

  it('a lone CR survives an edit elsewhere', async () => {
    const { handle, editor, picker } = await open(
      file('ci.log', new TextEncoder().encode('10%\r50%\r100%\ndone\n')),
      'en',
    )
    expect(picker('eol').textContent?.trim()).toBe('LF')
    expect(editor.state.doc.lines).toBe(3)
    editor.dispatch({ changes: { from: editor.state.doc.line(2).to, insert: '!' } })
    flushSync()
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe('10%\r50%\r100%\ndone!\n')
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

  it('a file whose edits were all undone is saved byte for byte', async () => {
    const mixed = new TextEncoder().encode('one\ntwo\r\nthree\nfour\n')
    for (const bytes of [gbk(), mixed]) {
      const { ctx, handle, editor } = await open(file('cities.txt', bytes))
      ctx.onEdit = vi.fn()
      editor.dispatch({ changes: { from: 0, insert: '新' } })
      editor.dispatch({ changes: { from: 5, to: 9 } })
      const changed = await handle.save()
      expect(changed.bytes).not.toEqual(bytes)
      while (handle.undo!());
      expect((await handle.save()).bytes).toBe(bytes)
      // the shell still hears of the undo: unsaved until a Save (shell.md, Save state)
      expect(ctx.onEdit).toHaveBeenLastCalledWith(changed.rev! + 2)
      // undone while a save wrote the edit: the next save holds the text shown
      handle.saved?.(changed, changed.rev)
      flushSync()
      expect(new TextDecoder().decode((await handle.save()).bytes)).toBe(editor.state.sliceDoc())
      handle.dispose()
    }
  })

  it('a Save after undoing every edit leaves the next edited Save in UTF-8', async () => {
    const { handle, editor, picker } = await open(file('cities.txt', gbk()))
    editor.dispatch({ changes: { from: 0, insert: '新' } })
    await handle.undo!()
    flushSync()
    const saved = await handle.save()
    expect([...saved.bytes]).toEqual([...gbk()])
    handle.saved!(saved, saved.rev)
    flushSync()
    expect(picker('encoding').textContent?.trim()).toBe('GBK → UTF-8')
    editor.dispatch({ changes: { from: 0, insert: '新' } })
    flushSync()
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe(`新${chinese}`)
    handle.dispose()
  })

  it('a line-ending change is one undo step', async () => {
    const { handle, editor, choose, picker } = await open(
      file('a.txt', new TextEncoder().encode('one\r\ntwo\r\n')),
    )
    const saved = async () => new TextDecoder().decode((await handle.save()).bytes)
    editor.dispatch({ changes: { from: 0, insert: 'x' } })
    flushSync()
    choose('eol', 'eol', 'LF')
    expect(await saved()).toBe('xone\ntwo\n')
    handle.undo!()
    flushSync()
    expect(picker('eol').textContent?.trim()).toBe('CRLF')
    expect(await saved()).toBe('xone\r\ntwo\r\n')
    handle.redo!()
    flushSync()
    expect(picker('eol').textContent?.trim()).toBe('LF')
    expect(await saved()).toBe('xone\ntwo\n')
    handle.dispose()
  })

  it("choosing the file's own encoding is no change: untouched text keeps its bytes", async () => {
    const original = file('cities.txt', encodeText(`${chinese}😀`, 'gb18030', false)!)
    const { handle, choose, ctx } = await open(original)
    choose('encoding', 'save', 'gb18030')
    expect(ctx.onDirty).not.toHaveBeenCalled()
    expect((await handle.save()).bytes).toBe(original.bytes)
    handle.dispose()
  })

  it('a recovery copy keeps the chosen save encoding after a reload', async () => {
    const first = await open(file('cities.txt', gbk()))
    first.editor.dispatch({ changes: { from: 0, insert: '新' } })
    flushSync()
    first.choose('encoding', 'save', 'gb18030')
    const recovery = await first.handle.save({ background: true })
    first.handle.dispose()
    // the reload mounts the recovery copy (shell.md, Save state)
    const { handle, editor, picker } = await open(recovery, 'ja')
    expect(editor.state.doc.toString()).toBe(`新${chinese}`)
    expect(picker('encoding').textContent?.trim()).toBe('GBK')
    editor.dispatch({ changes: { from: 0, insert: '旧' } })
    flushSync()
    const saved = await handle.save()
    expect([...saved.bytes]).toEqual([...encodeText(`旧新${chinese}`, 'gb18030', false)!])
    handle.dispose()
    // a clean reload restores the saved file itself: it keeps the encoding too
    const again = await open(saved, 'ja')
    again.editor.dispatch({ changes: { from: 0, insert: '再' } })
    flushSync()
    expect([...(await again.handle.save()).bytes]).toEqual([
      ...encodeText(`再旧新${chinese}`, 'gb18030', false)!,
    ])
    again.handle.dispose()
  })

  it('an unedited file reopened in another encoding keeps that reading after a reload', async () => {
    const original = file('cities.txt', gbk())
    const first = await open(original, 'en')
    first.choose('encoding', 'reopen', 'big5')
    const recovery = await first.handle.save({ background: true })
    expect(recovery.bytes).toBe(original.bytes)
    first.handle.dispose()
    const { handle, picker } = await open(recovery, 'en')
    expect(picker('encoding').textContent?.trim()).toContain('Big5')
    handle.dispose()
  })

  it('an unedited file saved with a chosen encoding keeps it after a reload', async () => {
    const first = await open(file('cities.txt', gbk()))
    first.choose('encoding', 'save', 'gb18030')
    const saved = await first.handle.save()
    first.handle.dispose()
    const { handle, editor } = await open(saved, 'ja')
    editor.dispatch({ changes: { from: 0, insert: '新' } })
    flushSync()
    expect([...(await handle.save()).bytes]).toEqual([
      ...encodeText(`新${chinese}`, 'gb18030', false)!,
    ])
    handle.dispose()
  })

  it("a file's own charset parameter is not a save encoding the user chose", async () => {
    const western = 'Café\n'
    const { handle, editor } = await open(
      {
        ...file('notes.txt', encodeText(western, 'windows-1252', false)!),
        mimeType: 'text/plain;charset=windows-1252',
      },
      'en',
    )
    editor.dispatch({ changes: { from: 0, insert: 'é' } })
    flushSync()
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe(`é${western}`)
    handle.dispose()
  })

  it("an encoding chosen while a save writes is the next save's", async () => {
    const { handle, editor, choose } = await open(file('cities.txt', gbk()))
    editor.dispatch({ changes: { from: 0, insert: '新' } })
    flushSync()
    const writing = await handle.save()
    choose('encoding', 'save', 'gb18030')
    handle.saved?.(writing, writing.rev)
    flushSync()
    expect([...(await handle.save()).bytes]).toEqual([
      ...encodeText(`新${chinese}`, 'gb18030', false)!,
    ])
    handle.dispose()
  })

  it("an encoding chosen back to the original while a save writes is the next save's", async () => {
    const { handle, choose, ctx } = await open(file('plain.txt', new TextEncoder().encode('abc\n')))
    ctx.onEdit = vi.fn()
    choose('encoding', 'save', 'utf-16le')
    const writing = await handle.save()
    choose('encoding', 'save', 'utf-8')
    expect(ctx.onEdit).toHaveBeenLastCalledWith(writing.rev! + 1)
    handle.saved?.(writing, writing.rev)
    flushSync()
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe('abc\n')
    handle.dispose()
  })

  it('Reopen with encoding keeps a chosen save encoding', async () => {
    const { handle, choose } = await open(file('plain.txt', new TextEncoder().encode('abc\n')))
    choose('encoding', 'save', 'utf-16le')
    choose('encoding', 'reopen', 'utf-8')
    expect([...(await handle.save()).bytes]).toEqual([...encodeText('abc\n', 'utf-16le', true)!])
    handle.dispose()
  })
})
