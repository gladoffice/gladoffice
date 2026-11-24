// SPDX-License-Identifier: Apache-2.0
// .gladdoc in the CLI (docs/spec/gladdoc.md, CLI and MCP; acceptance names).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { isGladdocZip, unpackGladdoc } from '@gladoffice/gladdoc'
import { describe, expect, it } from 'vitest'
import { readPackageFolder } from '../src/package-folder'
import { run, tempDir } from './helpers'

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'fixtures/docs/02-lists.docx')

/** the text of every block docs read lists */
async function blockTexts(path: string): Promise<string[]> {
  const r = await run(['docs', 'read', path, '--full', '--json'])
  expect(r.code, r.stderr).toBe(0)
  return r.json().detail.items.map((b: { text?: string }) => b.text ?? '')
}

/** the .gdt text entries of a folder form, by path */
function gdtFiles(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const [name, bytes] of readPackageFolder(dir))
    if (name.endsWith('.gdt')) out.set(name, Buffer.from(bytes).toString('utf-8'))
  return out
}

/** the 8-hex block ids at the left of a .gdt text */
const ids = (text: string) => [...text.matchAll(/^ *([0-9a-f]{8})\b/gm)].map((m) => m[1])

describe('gladoffice and .gladdoc', () => {
  it('convert docx to gladdoc and back', async () => {
    const dir = tempDir()
    const zip = join(dir, 'lists.gladdoc')
    const c = await run(['convert', DOCX, zip, '--json'])
    expect(c.code, c.stderr).toBe(0)
    expect(isGladdocZip(new Uint8Array(readFileSync(zip)))).toBe(true)
    // --to and --out say the same (the name, in document.json, from the file name)
    mkdirSync(join(dir, 'b'))
    const zip2 = join(dir, 'b', 'lists.gladdoc')
    expect((await run(['convert', DOCX, '--to', 'gladdoc', '--out', zip2])).code).toBe(0)
    expect(readFileSync(zip2)).toEqual(readFileSync(zip))

    const back = join(dir, 'back.docx')
    const b = await run(['convert', zip, '--to', 'docx', '--out', back, '--json'])
    expect(b.code, b.stderr).toBe(0)
    expect(await blockTexts(back)).toEqual(await blockTexts(DOCX))
    // a target of the docx, through the decoded docx
    const md = join(dir, 'lists.md')
    expect((await run(['convert', zip, md])).code).toBe(0)
    expect(readFileSync(md, 'utf-8').length).toBeGreaterThan(10)
  })

  it('convert to a gladdoc folder', async () => {
    const dir = tempDir()
    const folder = join(dir, 'lists.gladdoc')
    const c = await run(['convert', DOCX, `${folder}/`, '--json'])
    expect(c.code, c.stderr).toBe(0)
    expect(statSync(folder).isDirectory()).toBe(true)
    // the folder holds exactly the ZIP's entries
    mkdirSync(join(dir, 'zip'))
    const zip = join(dir, 'zip', 'lists.gladdoc')
    expect((await run(['convert', DOCX, zip])).code).toBe(0)
    const fromZip = unpackGladdoc(new Uint8Array(readFileSync(zip)))
    expect(readPackageFolder(folder)).toEqual(fromZip)
    // --folder says the same
    mkdirSync(join(dir, 'flagged'))
    const flagged = join(dir, 'flagged', 'lists.gladdoc')
    expect((await run(['convert', DOCX, '--to', 'gladdoc', '--out', flagged, '--folder'])).code).toBe(0)
    expect(readPackageFolder(flagged)).toEqual(fromZip)
    // and the folder converts back
    const back = join(dir, 'back.docx')
    expect((await run(['convert', folder, back])).code).toBe(0)
    expect(await blockTexts(back)).toEqual(await blockTexts(DOCX))
  })

  it('docs read and apply accept a gladdoc file and folder', async () => {
    const dir = tempDir()
    const zip = join(dir, 'doc.gladdoc')
    const folder = join(dir, 'folder.gladdoc')
    expect((await run(['convert', DOCX, zip])).code).toBe(0)
    expect((await run(['convert', DOCX, `${folder}/`])).code).toBe(0)
    const texts = await blockTexts(DOCX)
    expect(await blockTexts(zip)).toEqual(texts)
    expect(await blockTexts(folder)).toEqual(texts)
    expect((await run(['docs', 'check', folder, '--json'])).code).toBe(0)

    // a git checkout keeps its .git beside the entries
    mkdirSync(join(folder, '.git'))
    writeFileSync(join(folder, '.git', 'HEAD'), 'ref: refs/heads/main\n')
    const before = gdtFiles(folder)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'findReplace', find: 'Fire extinguishers in date', replace: 'Fire extinguishers in-date' },
      ]),
    )
    const index = texts.indexOf('Fire extinguishers in date')
    let written: string[] = []
    for (const path of [zip, folder]) {
      const r = await run(['docs', 'apply', path, '--ops', ops, '--json'])
      expect(r.code, r.stderr).toBe(0)
      written = r.json().detail.gladdoc.written ?? []
      expect((await blockTexts(path))[index]).toBe('Fire extinguishers in-date')
    }
    expect(isGladdocZip(new Uint8Array(readFileSync(zip)))).toBe(true)
    expect(existsSync(join(folder, '.git', 'HEAD'))).toBe(true)
    // only the changed text file was written, and the blocks the edit left keep their ids
    // (the edited one too once the engine keeps an edited paragraph's w14:paraId)
    const after = gdtFiles(folder)
    const changed = [...after.keys()].filter((name) => before.get(name) !== after.get(name))
    expect(changed).toHaveLength(1)
    expect(written).toEqual(changed)
    const [oldIds, newIds] = [before, after].map((m) => ids(m.get(changed[0]!)!))
    const edited = after.get(changed[0]!)!.split('\n').findIndex((l) => l.includes('in-date'))
    const editedId = ids(after.get(changed[0]!)!.split('\n')[edited]!)[0]
    expect(newIds.filter((id) => id !== editedId)).toEqual(
      oldIds.filter((_, i) => newIds[i] !== editedId),
    )
  })

  it('gladdoc check names a conflict marker', async () => {
    const dir = tempDir()
    const folder = join(dir, 'doc.gladdoc')
    expect((await run(['convert', DOCX, `${folder}/`])).code).toBe(0)
    expect((await run(['gladdoc', 'check', folder])).code).toBe(0)
    const [name, text] = [...gdtFiles(folder)][0]!
    const lines = text.split('\n')
    lines.splice(1, 0, '<<<<<<< ours', lines[1]!, '=======', '>>>>>>> theirs')
    writeFileSync(join(folder, ...name.split('/')), lines.join('\n'))
    const r = await run(['gladdoc', 'check', folder])
    expect(r.code).not.toBe(0)
    expect(r.stderr).toContain(`${name}:2`)
    // docs check names it too, as an error
    const d = await run(['docs', 'check', folder, '--json'])
    expect(d.json().detail.issues[0]).toMatchObject({ level: 'error', path: `${name}:2` })
  })
})
