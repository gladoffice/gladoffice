// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir, writeMinimalPdf } from './helpers'

describe('gladoffice render', () => {
  it('rasterizes a PDF directly, one PNG per page, 1-based names and --page', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'report.pdf'))
    const shots = join(dir, 'shots')
    const r = await run(['render', pdf, '--out', shots, '--scale', '2', '--json'])
    expect(r.code).toBe(0)
    const j = r.json()
    expect(j.detail.via).toBe('pdfium')
    expect(j.detail.files).toEqual([
      { page: 1, path: join(shots, 'report-01.png'), width: 1224, height: 1584 },
    ])
    expect(Array.from(readFileSync(j.detail.files[0].path).slice(0, 4))).toEqual([
      0x89, 0x50, 0x4e, 0x47,
    ])

    const one = await run(['render', pdf, '--out', shots, '--page', '1', '--json'])
    expect(one.code).toBe(0)
    expect(one.json().detail.files).toHaveLength(1)
    const beyond = await run(['render', pdf, '--out', shots, '--page', '2', '--json'])
    expect(beyond.code).toBe(1)
    expect(beyond.json().message).toContain('--page out of range (1-1)')
    const zero = await run(['render', pdf, '--out', shots, '--page', '0', '--json'])
    expect(zero.code).toBe(1)
    expect(zero.json().message).toContain('1 or more')
  })

  it('render adds rulers to the PNGs on request', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'report.pdf'))
    const shots = join(dir, 'shots')
    const r = await run(['render', pdf, '--out', shots, '--rulers', '--ruler-grid', '--json'])
    expect(r.code, r.stdout).toBe(0)
    const { files, rulers } = r.json().detail
    expect(rulers).toMatchObject({ unit: 'pt', grid: true })
    // the page (612×792 pt at 1 px a point) plus the bands
    expect(files[0]).toMatchObject({ width: 612 + rulers.left, height: 792 + rulers.top })
    const plain = await run(['render', pdf, '--out', join(dir, 'plain'), '--json'])
    expect(plain.json().detail.rulers).toBeUndefined()
    expect(plain.json().detail.files[0]).toMatchObject({ width: 612, height: 792 })
  })

  it('builds a contact sheet of every page', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'deck.pdf'), ['one', 'two'])
    const shots = join(dir, 'shots')
    const r = await run(['render', pdf, '--out', shots, '--grid', '--json'])
    expect(r.code).toBe(0)
    const grid = r.json().detail.grid
    expect(grid.path).toBe(join(shots, 'deck-grid.png'))
    expect(grid.tiles).toHaveLength(2)
    expect(r.json().summary).toContain('a contact sheet')
  })

  it.skipIf(process.platform === 'win32').each([
    ['page', [], 'report-01.png'],
    ['ruled page', ['--rulers', '--ruler-grid'], 'report-01.png'],
    ['grid', ['--grid'], 'report-grid.png'],
  ] as const)(
    'render refuses a %s symlink outside the allowed roots without changing its target',
    async (_kind, flags, name) => {
      const root = tempDir()
      const outside = join(tempDir(), 'sentinel.txt')
      writeFileSync(outside, 'keep me')
      const pdf = writeMinimalPdf(join(root, 'report.pdf'))
      const shots = join(root, 'shots')
      mkdirSync(shots)
      symlinkSync(outside, join(shots, name))
      const r = await run(['render', pdf, '--out', shots, ...flags, '--json'], {
        env: { ...process.env, GLADOFFICE_ALLOWED_ROOTS: root },
      })
      expect(r.code, r.stdout + r.stderr).not.toBe(0)
      expect(r.json()).toMatchObject({
        message: expect.stringContaining('outside GLADOFFICE_ALLOWED_ROOTS'),
        error: 'outside_allowed_roots',
        suggestion: 'use a path under one of detail.allowed_roots',
      })
      expect(readFileSync(outside, 'utf8')).toBe('keep me')
    },
  )

  it('answers unsupported for anything but PDF, and needs --out', async () => {
    const dir = tempDir()
    const txt = join(dir, 'notes.docx')
    writeFileSync(txt, 'x')
    const r = await run(['render', txt, '--out', join(dir, 'shots'), '--json'])
    expect(r.code).toBe(1)
    expect(r.json().error).toBe('unsupported')
    expect(r.json().message).toContain('only PDF pages')
    expect(r.json().detail.supported).toEqual(['pdf'])
    const noOut = await run(['render', writeMinimalPdf(join(dir, 'a.pdf')), '--json'])
    expect(noOut.code).toBe(1)
    expect(noOut.json().message).toContain('--out')
  })
})
