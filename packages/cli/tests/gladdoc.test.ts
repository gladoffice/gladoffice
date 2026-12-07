// SPDX-License-Identifier: Apache-2.0
// .gladdoc in the CLI (docs/spec/gladdoc.md, CLI and MCP; acceptance names).
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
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
    // --to and --out say the same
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
    expect(
      (await run(['convert', DOCX, '--to', 'gladdoc', '--out', flagged, '--folder'])).code,
    ).toBe(0)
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
        {
          op: 'findReplace',
          find: 'Fire extinguishers in date',
          replace: 'Fire extinguishers in-date',
        },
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
    // only the changed text file was written, and a one-word edit changes one line and no ids
    const after = gdtFiles(folder)
    const changed = [...after.keys()].filter((name) => before.get(name) !== after.get(name))
    expect(changed).toHaveLength(1)
    expect(written).toEqual(changed)
    const [oldLines, newLines] = [before, after].map((m) => m.get(changed[0]!)!.split('\n'))
    expect(newLines!.filter((line, i) => line !== oldLines![i])).toHaveLength(1)
    expect(ids(newLines!.join('\n'))).toEqual(ids(oldLines!.join('\n')))
  })

  it('the name is never taken from the file or folder name: renaming changes no byte', async () => {
    const dir = tempDir()
    const one = join(dir, 'one.gladdoc')
    const two = join(dir, 'two.gladdoc')
    expect((await run(['convert', DOCX, `${one}/`])).code).toBe(0)
    expect((await run(['convert', DOCX, `${two}/`])).code).toBe(0)
    expect(readPackageFolder(one)).toEqual(readPackageFolder(two))
    expect(JSON.parse(readFileSync(join(one, 'document.json'), 'utf-8')).name).toBeUndefined()
    // a rename and a save that changes nothing leave every file as it was
    const before = readPackageFolder(one)
    const renamed = join(dir, 'renamed.gladdoc')
    renameSync(one, renamed)
    const again = await run(['convert', DOCX, `${renamed}/`, '--force', '--json'])
    expect(again.code, again.stderr).toBe(0)
    expect(again.json().detail.gladdoc.written).toEqual([])
    expect(readPackageFolder(renamed)).toEqual(before)
  })

  it('a folder a checkout gave CRLF line ends is read, left alone by a save that changes nothing, and keeps them', async () => {
    const dir = tempDir()
    const folder = join(dir, 'crlf.gladdoc')
    expect((await run(['convert', DOCX, `${folder}/`])).code).toBe(0)
    for (const [name, bytes] of readPackageFolder(folder))
      if (/\.(gdt|json|xml|txt|rels)$|^mimetype$/.test(name))
        writeFileSync(
          join(folder, ...name.split('/')),
          Buffer.from(bytes).toString('utf-8').replace(/\n/g, '\r\n'),
        )
    expect((await run(['gladdoc', 'check', folder])).code).toBe(0)
    const texts = await blockTexts(DOCX)
    expect(await blockTexts(folder)).toEqual(texts)
    // the same document written again changes no file
    const again = await run(['convert', DOCX, `${folder}/`, '--force', '--json'])
    expect(again.code, again.stderr).toBe(0)
    expect(again.json().detail.gladdoc.written).toEqual([])
    // an edit writes the one text file it changes, and it is still CRLF throughout
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'findReplace',
          find: 'Fire extinguishers in date',
          replace: 'Fire extinguishers in-date',
        },
      ]),
    )
    const r = await run(['docs', 'apply', folder, '--ops', ops, '--json'])
    expect(r.code, r.stderr).toBe(0)
    const [written] = r.json().detail.gladdoc.written as string[]
    expect(r.json().detail.gladdoc.written).toHaveLength(1)
    const text = readFileSync(join(folder, ...written!.split('/')), 'utf-8')
    expect(text).toContain('Fire extinguishers in-date')
    expect(text.replace(/\r\n/g, '')).not.toContain('\n')
  })

  it('a gladdoc of a newer minor opens read-only: check warns, info says so, no write goes over it', async () => {
    const dir = tempDir()
    const folder = join(dir, 'newer.gladdoc')
    expect((await run(['convert', DOCX, `${folder}/`])).code).toBe(0)
    const json = join(folder, 'document.json')
    writeFileSync(
      json,
      readFileSync(json, 'utf-8').replace('"minor": 0,', '"minor": 1,\n  "colour": "red",'),
    )
    const snapshot = readPackageFolder(folder)
    const check = await run(['gladdoc', 'check', folder])
    expect(check.code, check.stderr).toBe(0)
    expect(check.stdout).toContain('made by a newer GladOffice')
    const info = (await run(['info', folder, '--json'])).json()
    expect(info.detail).toMatchObject({ verifies: true, read_only: true })
    expect(info.summary).toContain('read-only')
    // an edit in place, and a conversion over it, are refused and change nothing
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'findReplace',
          find: 'Fire extinguishers in date',
          replace: 'Fire extinguishers in-date',
        },
      ]),
    )
    const refused = await run(['docs', 'apply', folder, '--ops', ops, '--json'])
    expect(refused.code).toBe(2)
    expect(refused.stdout + refused.stderr).toContain('newer GladOffice')
    expect((await run(['convert', DOCX, `${folder}/`, '--force'])).code).toBe(2)
    expect(readPackageFolder(folder)).toEqual(snapshot)
    // a copy elsewhere is the Save As: it opens, carries the ids and is minor 0
    const copy = join(dir, 'copy.gladdoc')
    const saved = await run(['docs', 'apply', folder, '--ops', ops, '--out', copy, '--json'])
    expect(saved.code, saved.stderr).toBe(0)
    const copied = unpackGladdoc(new Uint8Array(readFileSync(copy)))
    expect(JSON.parse(Buffer.from(copied.get('document.json')!).toString('utf-8'))).toMatchObject({
      schema: 1,
      minor: 0,
    })
    expect((await blockTexts(copy)).includes('Fire extinguishers in-date')).toBe(true)
  })

  it('a gladdoc of a newer major is the newer_format error; a file put in the folder is warned about', async () => {
    const dir = tempDir()
    const folder = join(dir, 'doc.gladdoc')
    expect((await run(['convert', DOCX, `${folder}/`])).code).toBe(0)
    writeFileSync(join(folder, 'notes.txt'), 'to do')
    const noted = await run(['gladdoc', 'check', folder, '--json'])
    expect(noted.code, noted.stderr).toBe(0)
    expect(noted.json().detail.issues).toEqual([
      expect.objectContaining({ code: 'unknown-entry', path: 'notes.txt', severity: 'warning' }),
    ])
    // docs check (docs_check over MCP, which has no gladdoc tool) gives the same finding
    const checked = await run(['docs', 'check', folder, '--json'])
    expect(JSON.stringify(checked.json().detail)).toContain('gladdoc_unknown-entry')
    const json = join(folder, 'document.json')
    writeFileSync(json, readFileSync(json, 'utf-8').replace('"schema": 1,', '"schema": 2,'))
    for (const argv of [
      ['gladdoc', 'check', folder, '--json'],
      ['docs', 'read', folder, '--json'],
    ]) {
      const r = await run(argv)
      expect(r.code, argv.join(' ')).toBe(2)
      expect(r.json()).toMatchObject({
        code: 'newer_format',
        detail: { format: 'gladdoc', file_schema: 2, app_schema: 1 },
      })
    }
    // a batch convert skips it with the same code, and converts the others
    const plain = join(dir, 'plain.gladdoc')
    expect((await run(['convert', DOCX, plain])).code).toBe(0)
    const out = join(dir, 'out')
    mkdirSync(out)
    const batch = await run(['convert', plain, folder, '--to', 'docx', '--out', out, '--json'])
    expect(batch.json().detail.converted).toHaveLength(1)
    expect(batch.json().detail.skipped).toEqual([
      expect.objectContaining({
        code: 'newer_format',
        message: expect.stringContaining('file schema 2; this version reads 1'),
      }),
    ])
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

  it('info describes a gladdoc file and folder', async () => {
    const dir = tempDir()
    const pictures = join(REPO, 'fixtures/docs/06-images-inline.docx')
    const zip = join(dir, 'pictures.gladdoc')
    const folder = join(dir, 'folder.gladdoc')
    expect((await run(['convert', pictures, zip])).code).toBe(0)
    expect((await run(['convert', pictures, `${folder}/`])).code).toBe(0)
    const docx = (await run(['info', pictures, '--json'])).json().detail
    const media = [...unpackGladdoc(new Uint8Array(readFileSync(zip))).keys()].filter((n) =>
      n.startsWith('media/'),
    )
    expect(media.length).toBeGreaterThan(0)
    for (const [path, form] of [
      [zip, 'zip'],
      [folder, 'folder'],
    ] as const) {
      const r = await run(['info', path, '--json'])
      expect(r.code, r.stderr).toBe(0)
      const d = r.json().detail
      expect(d).toMatchObject({
        format: 'gladdoc',
        form,
        kind: 'document',
        verifies: true,
        errors: 0,
        blocks: docx.blocks,
        block_types: docx.block_types,
        media: media.length,
      })
      expect(d.block_ids).toBeGreaterThanOrEqual(docx.blocks)
      expect(d.media_bytes).toBeGreaterThan(0)
      expect(r.json().summary).toContain('verifies')
    }
    // a .gladdoc under another name is described by its mimetype
    const misnamed = join(dir, 'pictures.zip')
    writeFileSync(misnamed, readFileSync(zip))
    const m = await run(['info', misnamed, '--json'])
    expect(m.code, m.stderr).toBe(0)
    expect(m.json().detail).toMatchObject({ format: 'gladdoc', extension: 'zip', verifies: true })
  })

  it('info says a gladdoc with a conflict marker does not verify', async () => {
    const dir = tempDir()
    const folder = join(dir, 'doc.gladdoc')
    expect((await run(['convert', DOCX, `${folder}/`])).code).toBe(0)
    const [name, text] = [...gdtFiles(folder)][0]!
    const lines = text.split('\n')
    lines.splice(1, 0, '<<<<<<< ours', lines[1]!, '=======', '>>>>>>> theirs')
    writeFileSync(join(folder, ...name.split('/')), lines.join('\n'))
    const r = await run(['info', folder, '--json'])
    expect(r.code, r.stderr).toBe(0)
    const d = r.json().detail
    expect(d).toMatchObject({ format: 'gladdoc', form: 'folder', verifies: false })
    expect(d.errors).toBeGreaterThan(0)
    expect(d.blocks).toBeUndefined()
    expect(r.json().summary).toContain('gladdoc check')
  })
})
