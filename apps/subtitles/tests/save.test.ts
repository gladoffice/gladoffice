// SPDX-License-Identifier: Apache-2.0
// Saving loses nothing silently (docs/spec/subtitles.md, 9).
import { flushSync } from 'svelte'
import { expect, it, vi } from 'vitest'
import { encodeText } from '@gladoffice/platform/text-legacy'
import { editDuringSave } from '../../../tools/testing/edit-during-save.mjs'
import {
  close,
  dialog,
  one,
  open,
  press,
  setup,
  srt,
  subtitleFile,
  text,
  type,
  ui,
  written,
} from './harness'

setup()

/** a cue of an ASS file with a style and a position, which LRC and SRT cannot hold */
const ASS = `[Script Info]
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize
Style: Default,Arial,40

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\pos(10,20)}Hello
`

/** a Windows-1252 file: Chinese typed into it needs another encoding */
const CAFE = new Uint8Array([
  ...new TextEncoder().encode('1\n00:00:01,000 --> 00:00:02,000\nCaf'),
  0xe9,
  0x0a,
])

const losses = async () => {
  const shown = await dialog('losses')
  return [...shown.querySelectorAll('li')].map((li) => li.textContent)
}
const answer = (button: 'action' | 'cancel') => {
  one<HTMLButtonElement>(`[data-su-${button}]`).click()
  flushSync()
}

it('an unedited file is saved byte for byte', async () => {
  // mixed line ends, a time that cannot be read, no line end at the end
  const odd = '1\r\n00:00:01,000 --> 00:00:02,000\r\nHello\n\n\n2\n0:0:3,0 -> bad\nthere'
  await open(subtitleFile(odd))
  expect(await written()).toBe(odd)
  type('Hello!')
  ui.handle.undo!()
  expect(await written()).toBe(odd)
})

it('a new document is an empty SRT, and its cue saves', async () => {
  await open()
  expect(ui.ctx.onTitle).toHaveBeenLastCalledWith('Untitled.srt')
  press('Insert')
  type('First')
  expect(await written()).toBe('1\n00:00:00,000 --> 00:00:02,000\nFirst\n')
  expect(ui.handle.saveFormats!()[0]!.id).toBe('srt')
})

it('Save As names what the format cannot hold', async () => {
  await open(subtitleFile(ASS, 'film.ass'))
  // the shell writes another format than the opened file's as a copy
  const cancelled = ui.handle.save({ format: 'srt', copy: true })
  expect(await losses()).toEqual(['styles', 'positions'])
  expect(one('[data-su-dialog]').textContent).toContain('.srt cannot hold everything')
  answer('cancel')
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
  const saving = ui.handle.save({ format: 'srt', copy: true })
  await losses()
  answer('action')
  const file = await saving
  expect(file.name).toBe('film.srt')
  expect(file.notices).toBeUndefined()
  expect(new TextDecoder().decode(file.bytes)).toContain('00:00:01,000 --> 00:00:02,000\nHello\n')
  expect(ui.ctx.request).not.toHaveBeenCalled()
})

it('a Save that would lose something goes on through Save As', async () => {
  await open(subtitleFile(CAFE))
  expect((await ui.handle.save()).bytes).toEqual(CAFE)
  type('咖啡')
  const saving = ui.handle.save()
  saving.catch(() => {})
  const said = await losses()
  expect(said).toHaveLength(1)
  expect(said[0]).toContain('lacks a character of the text, so UTF-8 is used')
  expect(one('[data-su-action]').textContent).toBe('Save As…')
  answer('action')
  await expect(saving).rejects.toMatchObject({ name: 'AbortError' })
  await vi.waitFor(() => expect(ui.ctx.request).toHaveBeenCalledWith('save-as'))
  // the Save As that follows has its answer, and so has every later Save of the file
  const file = await ui.handle.save({ format: 'srt' })
  ui.handle.saved!(file, file.rev)
  type('咖啡馆')
  expect(await written()).toContain('咖啡馆')
  expect(one('[data-su-dialog]')).toBeNull()
})

it('a recovery copy that lost something asks where to save', async () => {
  await open(subtitleFile(CAFE))
  type('咖啡')
  const copy = await ui.handle.save({ background: true })
  expect(copy.saveAsFirst).toBe(true)
  close()
  await open(subtitleFile(srt(1)))
  type('Edited')
  expect((await ui.handle.save({ background: true })).saveAsFirst).toBeUndefined()
})

it("an AI's save and a Duplicate ask nothing and say what was lost", async () => {
  await open(subtitleFile(ASS, 'film.ass'))
  const file = await ui.handle.save({ format: 'vtt', agent: true })
  expect(file.notices).toEqual(['styles', 'positions'])
  close()
  await open(subtitleFile(CAFE))
  type('咖啡')
  expect((await ui.handle.save({ copy: true })).notices).toHaveLength(1)
  expect(one('[data-su-dialog]')).toBeNull()
})

/** a Cyrillic file, which reads as Western letters */
const RUSSIAN = '1\n00:00:01,000 --> 00:00:02,000\nПривет, как дела?\n'
const CYRILLIC = encodeText(RUSSIAN, 'windows-1251', false)!

it('a file that does not read well says so, and reads again in the encoding chosen', async () => {
  await open(subtitleFile(CYRILLIC))
  expect(one('[role="status"]').textContent).toContain('does not read well as Western')
  const picker = () => one<HTMLButtonElement>('[data-command="status.encoding"]')
  picker().click()
  flushSync()
  // the list's code loads with the first press (LazySelect)
  const option = await vi.waitFor(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
    const row = rows.find((each) => each.textContent!.includes('Cyrillic'))
    expect(row).toBeDefined()
    return row!
  })
  option.click()
  await vi.waitFor(() => expect(text().value).toBe('Привет, как дела?'))
  flushSync()
  expect(one('[role="status"]').textContent).toBe('')
  expect(ui.ctx.onDirty).not.toHaveBeenCalled()
  expect((await ui.handle.save()).bytes).toEqual(CYRILLIC)
  type('Пока')
  expect(picker().disabled).toBe(true)
  // the file's own encoding again, and nobody has to be asked
  expect((await ui.handle.save()).bytes).toEqual(
    encodeText(RUSSIAN.replace('Привет, как дела?', 'Пока'), 'windows-1251', false),
  )
})

it('a file that does not read well is written over only when a person says so', async () => {
  await open(subtitleFile(CYRILLIC))
  type('Edited')
  await expect(ui.handle.save({ agent: true })).rejects.toThrow('does not read well')
  const saving = ui.handle.save()
  saving.catch(() => {})
  expect(await losses()).toEqual(['the text that does not read well as Western (Windows-1252)'])
  answer('cancel')
  await expect(saving).rejects.toMatchObject({ name: 'AbortError' })
  expect((await ui.handle.save({ background: true })).saveAsFirst).toBe(true)
})

it('a save that did not end is not the saved document', async () => {
  await open(subtitleFile(srt(1)))
  type('Edited')
  await ui.handle.save()
  // the shell could not write it: no `saved`; the edit is taken back and the file saved
  ui.handle.undo!()
  const file = await ui.handle.save()
  ui.handle.saved!(file, file.rev)
  flushSync()
  expect(await written()).toBe(srt(1))
})

it('an edit made while a save writes keeps the tab unsaved', async () => {
  let rev = 0
  await open(subtitleFile(srt(1)), { onEdit: (now: number) => (rev = now) })
  let n = 0
  await editDuringSave({
    save: () => ui.handle.save(),
    edit: () => type(`Edit ${++n}`),
    reported: () => rev,
    saved: (file: Awaited<ReturnType<typeof ui.handle.save>>) => ui.handle.saved!(file, file.rev),
  })
  expect(await written()).toContain('Edit 3')
})

it('says what it cannot read', async () => {
  // text no cue is found in opens, with nothing lost; bytes that are no text do not
  await open(subtitleFile('just a letter\n'))
  expect(await written()).toBe('just a letter\n')
  close()
  await expect(open(subtitleFile(new Uint8Array([0, 1, 2, 0xff, 0, 0])))).rejects.toThrow(
    'film.srt cannot be read as subtitles.',
  )
})

it('a TTML file that is not XML is refused with its line', async () => {
  const text = '<tt>\n<body>\n<p begin="1s" end="2s">a</div>\n</body>\n</tt>\n'
  await expect(open(subtitleFile(text, 'film.ttml'))).rejects.toThrow(
    'film.ttml cannot be read as subtitles: line 3 is not valid XML.',
  )
})
