// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { makeWorkbook, run, tempDir, writeMinimalPdf } from './helpers'

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')
const PPTX = join(REPO, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')

describe('gladoffice cli', () => {
  it('prints help and usage errors with the documented exit codes', async () => {
    expect((await run([])).code).toBe(1)
    const help = await run(['--help'])
    expect(help.code).toBe(0)
    expect(help.stdout).toContain('5 a check with --fail-on found an issue')
    expect((await run(['help', 'convert'])).stdout).toContain('Usage: gladoffice convert')
    const unknown = await run(['frobnicate', '--json'])
    expect(unknown.code).toBe(1)
    expect(unknown.json()).toMatchObject({ status: 'error', exit_code: 1, tool: 'frobnicate' })
    expect((await run(['--version'])).stdout).toMatch(/^gladoffice \d/)
  })

  it('option_ignored names the options the call had no use for', async () => {
    const out = join(tempDir(), 'x.txt')
    const convert = ['convert', DOCX, '--to', 'txt', '--out', out, '--force', '--fps', '30']
    const ignored = async (args: string[]) =>
      ((await run([...args, '--json'])).json().warnings as { code: string; message: string }[])
        .filter((w) => w.code === 'option_ignored')
        .map((w) => w.message)
    expect(await ignored(convert)).toEqual(['--fps had no effect on this convert'])
    expect((await run(convert)).stderr).toContain('warning: --fps had no effect on this convert')
    expect(await ignored(convert.slice(0, -2))).toEqual([])
    // the front door hands the same flags on
    expect(await ignored(['export', ...convert.slice(1)])).toHaveLength(1)
  })

  it('reports a missing file as exit code 2', async () => {
    const r = await run(['info', '/nonexistent/x.docx', '--json'])
    expect(r.code).toBe(2)
    expect(r.json().message).toContain('file not found')
  })

  it('info describes docx, pptx, csv and markdown without any app process', async () => {
    const docx = await run(['info', DOCX, '--json'])
    expect(docx.code).toBe(0)
    expect(docx.json().detail).toMatchObject({ format: 'docx' })
    expect(docx.json().detail.blocks).toBeGreaterThan(0)

    const pptx = await run(['info', PPTX, '--json'])
    expect(pptx.code).toBe(0)
    expect(pptx.json().detail.slides).toBeGreaterThan(0)
    expect(pptx.json().detail.slide_size_in.width).toBeGreaterThan(0)

    const dir = tempDir()
    const csv = join(dir, 'data.csv')
    writeFileSync(csv, 'name,qty\nApple,3\nPear,5\n')
    const csvInfo = await run(['info', csv, '--json'])
    expect(csvInfo.json().detail).toMatchObject({ rows: 3, columns: 2, delimiter: ',' })

    const md = join(dir, 'notes.md')
    writeFileSync(md, '# Title\n\ntext\n\n## Sub\n')
    const mdInfo = await run(['info', md])
    expect(mdInfo.code).toBe(0)
    expect(mdInfo.stdout).toContain('headings: 2')
  })

  it('info describes a .gladmusic song and a .glad design', async () => {
    const dir = tempDir()
    const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
    const song = await run(
      [
        'music',
        'create',
        '--out',
        'song.gladmusic',
        '--title',
        'Tide',
        '--key',
        'D major',
        '--json',
      ],
      { cwd: dir, env },
    )
    expect(song.code, song.stdout).toBe(0)
    const music = await run(['info', join(dir, 'song.gladmusic'), '--json'], { cwd: dir, env })
    expect(music.code, music.stdout).toBe(0)
    expect(music.json().detail).toMatchObject({
      format: 'gladmusic',
      title: 'Tide',
      key: 'D major',
    })
    const design = await run(
      ['design', 'create', '--blank', '1080x1080', '--out', 'post.glad', '--json'],
      { cwd: dir, env },
    )
    expect(design.code, design.stdout).toBe(0)
    const glad = await run(['info', join(dir, 'post.glad'), '--json'], { cwd: dir, env })
    expect(glad.code, glad.stdout).toBe(0)
    expect(glad.json().detail).toMatchObject({
      format: 'glad',
      width: 1080,
      height: 1080,
      pages: 1,
    })
  })

  it('info counts pdf pages and flags encrypted files', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'one.pdf'))
    const r = await run(['info', pdf, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toMatchObject({ pages: 1, encrypted: false })
    // a password nobody asked for must not flip the flag
    const pw = await run(['--json', 'info', pdf, '--password', 'x'])
    expect(pw.json().detail).toMatchObject({ pages: 1, encrypted: false })
  })

  it('converts csv to xlsx and refuses to overwrite without --force', async () => {
    const dir = tempDir()
    const csv = join(dir, 'data.csv')
    writeFileSync(csv, 'name,qty\nApple,3\n')
    const first = await run(['convert', csv, '--to', 'xlsx', '--json'])
    expect(first.code).toBe(0)
    const out = first.json().output_path as string
    expect(out).toBe(join(dir, 'data.xlsx'))
    const zip = await JSZip.loadAsync(readFileSync(out))
    const strings = await zip.file('xl/sharedStrings.xml')!.async('string')
    expect(strings).toContain('>Apple<')

    const again = await run(['convert', csv, '--to', 'xlsx', '--json'])
    expect(again.code).toBe(2)
    expect((await run(['convert', csv, '--to', 'xlsx', '--force'])).code).toBe(0)
  })

  it('rejects unsupported routes as a usage error', async () => {
    const r = await run(['convert', DOCX, '--to', 'pptx', '--json'])
    expect(r.code).toBe(1)
    // the targets of a .docx, as an array (conversions.md, Export front door)
    expect(r.json().detail.supported).toEqual(expect.arrayContaining(['md', 'html', 'epub']))
  })

  it('converts pdf to docx through the local engine', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'one.pdf'), 'Converted by gladoffice')
    const r = await run([
      'convert',
      pdf,
      '--to',
      'docx',
      '--out',
      join(dir, 'sub/one.docx'),
      '--json',
    ])
    expect(r.code).toBe(0)
    expect(r.json().detail.pages).toBe(1)
    const out = r.json().output_path as string
    expect(existsSync(out)).toBe(true)
    const zip = await JSZip.loadAsync(readFileSync(out))
    const doc = await zip.file('word/document.xml')!.async('string')
    expect(doc).toContain('Converted by gladoffice')
  })

  it('info reads workbook sheets through the xlsx engine', async () => {
    const r = await run(['info', await makeWorkbook(tempDir()), '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail.sheets.length).toBeGreaterThan(0)
    expect(r.json().detail.sheets[0]).toMatchObject({ name: expect.any(String) })
  })
})

describe('option validation', () => {
  it('rejects an option the command does not define instead of ignoring it', async () => {
    const r = await run(['info', DOCX, '--dry-run', '--json'])
    expect(r.code).toBe(1)
    expect(r.json().message).toContain('--dry-run')
    expect(r.json().detail.options).toContain('--password')
  })
})
