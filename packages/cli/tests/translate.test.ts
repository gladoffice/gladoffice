// SPDX-License-Identifier: Apache-2.0
// docs/spec/translate-offline.md, CLI and MCP; the engine stubbed, as its models are not in CI.
import { copyFileSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { createDocument, createText } from '@gladoffice/artboard/utils/factory'
import type { OfflineTranslator } from '@gladoffice/translate'
import { nodeTranslator } from '@gladoffice/translate/node'
import { run, tempDir, writeGladFile } from './helpers'
import { book } from './xlsx-helpers'

const { engine, shout } = vi.hoisted(() => {
  // marks and tags stay as they are
  const shout = (text: string) =>
    text.replace(/<[^>]*>|[^<]+/g, (s) => (s[0] === '<' ? s : s.toUpperCase()))
  const engine = {
    availability: vi.fn<OfflineTranslator['availability']>(async () => ({ state: 'ready' })),
    translate: vi.fn<OfflineTranslator['translate']>(async ({ texts }) =>
      texts.map(({ text }) => shout(text)),
    ),
  }
  return { engine, shout }
})
vi.mock('@gladoffice/translate/node', () => ({ nodeTranslator: vi.fn(() => engine) }))

const env: NodeJS.ProcessEnv = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
delete env.GLADOFFICE_TRANSLATE_DIR
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const texts = async (command: string, file: string): Promise<string[]> =>
  (await cli([command, 'read', file, '--texts'], '/'))
    .json()
    .detail.texts.map(({ text }: { text: string }) => text)

beforeEach(() => vi.clearAllMocks())

it('translate writes a copy in the other language', async () => {
  const dir = tempDir()
  const office = (ext: string) => {
    const file = join(dir, `file.${ext}`)
    copyFileSync(resolve(__dirname, `../../ooxml-repair/tests/fixtures/hidden-data.${ext}`), file)
    return file
  }
  const doc = createDocument({ name: 'Poster', width: 400, height: 300 })
  doc.pages[0]!.elements = [createText({ id: 'title', text: 'Hello' })]
  const workbook = await book(dir, [
    ['Task', 'State'],
    ['Paint', 'open'],
    ['Total', '=COUNTIF(B2:B2,"open")'],
  ])
  for (const [command, file] of [
    ['docs', office('docx')],
    ['slides', office('pptx')],
    ['sheet', workbook],
    ['design', await writeGladFile(join(dir, 'poster.glad'), doc)],
  ] as const) {
    const before = await texts(command, file)
    const r = await cli(['translate', file, '--from', 'en', '--to', 'fr'], dir)
    expect(r.code, r.stdout).toBe(0)
    const copy = file.replace(/(\.\w+)$/, '-fr$1')
    expect(await texts(command, copy), command).toEqual(before.map(shout))
    expect(await texts(command, file)).toEqual(before)
    expect(r.json().detail).toMatchObject({ from: 'en', to: 'fr', kept: [] })
  }
  expect(engine.translate.mock.calls[0]![0].route).toEqual(['en-fr'])
  expect(nodeTranslator).toHaveBeenCalledWith(resolve(__dirname, '../../translate/files'))
}, 180_000)

it('translate says what it cannot do, and writes nothing', async () => {
  const dir = tempDir()
  const file = await book(dir, [['Task', 'State']])
  const refused = async (...flags: string[]) => {
    const r = await cli(['translate', file, ...flags], dir)
    expect(r.code).not.toBe(0)
    return r.stdout
  }
  expect(await refused()).toContain('--to')
  expect(await refused('--to', 'tlh')).toContain('tlh')
  expect(await refused('--from', 'zh', '--to', 'zh-TW')).toContain('no translation from zh')
  engine.availability.mockResolvedValueOnce({ state: 'missing' })
  expect(await refused('--from', 'fr', '--to', 'de')).toContain('fr-en and en-de')
  expect(existsSync(file.replace(/(\.\w+)$/, '-de$1'))).toBe(false)
  expect(engine.translate).not.toHaveBeenCalled()
})
