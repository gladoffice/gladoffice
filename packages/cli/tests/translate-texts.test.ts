// SPDX-License-Identifier: Apache-2.0
// A whole document's texts for a translation by an outside agent (docs/spec/translate-document.md,
// Outside agents): `read --texts` and the op writeTexts of docs, slides and design.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { createDocument, createText } from '@gladoffice/artboard/utils/factory'
import { run, tempDir, writeGladFile } from './helpers'

const FIXTURES = resolve(__dirname, '../../ooxml-repair/tests/fixtures')

interface Listed {
  id: string
  text: string
  page?: number
}

async function texts(command: string, file: string, ...flags: string[]): Promise<Listed[]> {
  const r = await run([command, 'read', file, '--texts', '--json', ...flags])
  expect(r.code, r.stdout).toBe(0)
  return r.json().detail.texts
}

async function apply(command: string, file: string, ops: unknown[], ...flags: string[]) {
  const path = join(tempDir(), 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return run([command, 'apply', file, '--ops', path, '--json', ...flags])
}

const shout = (list: Listed[]) =>
  Object.fromEntries(list.map(({ id, text }) => [id, text.toUpperCase()]))

async function files(): Promise<[string, string][]> {
  const dir = tempDir()
  const office = (['docx', 'pptx'] as const).map((ext) => {
    copyFileSync(join(FIXTURES, `hidden-data.${ext}`), join(dir, `file.${ext}`))
    return join(dir, `file.${ext}`)
  })
  const doc = createDocument({ name: 'Poster', width: 400, height: 300 })
  doc.pages[0]!.elements = [createText({ id: 'title', text: 'Hello' })]
  return [
    ['docs', office[0]!],
    ['slides', office[1]!],
    ['design', await writeGladFile(join(dir, 'poster.glad'), doc)],
  ]
}

it('read --texts lists every text, and writeTexts writes a translation of them', async () => {
  for (const [command, file] of await files()) {
    const before = await texts(command, file)
    expect(before.length, command).toBeGreaterThan(0)
    const done = await apply(command, file, [
      { op: 'writeTexts', texts: shout(before), lang: 'fr' },
    ])
    expect(done.code, done.stdout).toBe(0)
    expect(await texts(command, file), command).toEqual(
      before.map((text) => ({ ...text, text: text.text.toUpperCase() })),
    )
  }
}, 180_000)

it('one slide or page of the texts, counted from 0', async () => {
  const [, [, deck], [, design]] = (await files()) as [never, [string, string], [string, string]]
  expect(new Set((await texts('slides', deck, '--slide', '0')).map(({ page }) => page))).toEqual(
    new Set([0]),
  )
  expect((await texts('design', design, '--page', '0'))[0]!.page).toBe(0)
}, 180_000)

it('a wrong id, wrong marks, other ops beside it and --track are refused, and the file stays', async () => {
  for (const [command, file] of await files()) {
    const was = readFileSync(file)
    const [first] = await texts(command, file)
    const refused = async (why: RegExp, ops: unknown[], ...flags: string[]) => {
      const r = await apply(command, file, ops, ...flags)
      expect(r.code, command).not.toBe(0)
      expect(r.stdout + r.stderr).toMatch(why)
      expect(readFileSync(file).equals(was), command).toBe(true)
    }
    const op = { op: 'writeTexts', texts: { [first!.id]: 'Bonjour' }, lang: 'fr' }
    await refused(/no text has the id nope/, [{ ...op, texts: { nope: 'x' } }])
    await refused(/marks are not those/, [{ ...op, texts: { [first!.id]: '<9>Bonjour</9>' } }])
    if (command === 'design') continue
    await refused(/lang must be/, [{ ...op, lang: '' }])
    await refused(/alone in its batch/, [op, op])
    if (command === 'docs') await refused(/tracked changes/, [op], '--track')
  }
}, 180_000)

it('setDocumentInfo joins a translation, for the translated title', async () => {
  for (const [command, file] of (await files()).slice(0, 2)) {
    const [first] = await texts(command!, file!)
    const done = await apply(command!, file!, [
      { op: 'writeTexts', texts: { [first!.id]: first!.text }, lang: 'fr' },
      { op: 'setDocumentInfo', title: 'Le plan' },
    ])
    expect(done.code, done.stdout).toBe(0)
    expect(done.json().detail.info.title).toBe('Le plan')
  }
}, 180_000)
