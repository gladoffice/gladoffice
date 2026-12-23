// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Large files outside git: the build needs the packed files.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, afterAll, vi } from 'vitest'
import { assertPackedFiles, sparseBuild } from '../config/packed-files'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

it('refuses to build without the packed files fetched', () => {
  const root = tempDir('gladoffice-packed-files-')
  const put = (rel: string, body: string) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), body)
  }
  // a checkout without packs.json (a fork that keeps the files in git) builds as before
  expect(() => assertPackedFiles(root)).not.toThrow()
  const files = {
    'packages/templates/assets/img/sea.webp': ['0', 3, 'img-1-01.tar'],
    'packages/fonts/hosted/manifest.json': ['0', 2, 'fonts-1-01.tar'],
  }
  writeFileSync(join(root, 'packs.json'), JSON.stringify({ files }))
  expect(() => assertPackedFiles(root)).toThrow(/2 packed file\(s\) .*img\/sea\.webp.*assets:fetch/)
  put('packages/templates/assets/img/sea.webp', 'sea')
  // other bytes under the pinned name (a regenerated file not fetched again)
  put('packages/fonts/hosted/manifest.json', '{"a":1}')
  expect(() => assertPackedFiles(root)).toThrow(/1 packed file\(s\) .*manifest\.json.*--replace/)
  put('packages/fonts/hosted/manifest.json', '{}')
  expect(() => assertPackedFiles(root)).not.toThrow()
})

it('builds without the files of an optional pack', () => {
  const root = tempDir('gladoffice-packed-files-')
  const files = { 'packages/tts/files/model.onnx': ['0', 3, 'tts-1-01.tar'] }
  writeFileSync(join(root, 'packs.json'), JSON.stringify({ files }))
  expect(() => assertPackedFiles(root)).not.toThrow()
})

it('refuses to build without the SVG asset library, the model library or the AI fill model', () => {
  const root = tempDir('gladoffice-packed-files-')
  const files = {
    'packages/model-library/files/models/kenney-a.glb': ['0', 3, 'models-1-01.tar'],
    'apps/svg/library/index.json': ['0', 2, 'svg-library-1-01.tar'],
    'packages/cutout/inpaint/model.onnx': ['0', 5, 'inpaint-1-01.tar'],
  }
  writeFileSync(join(root, 'packs.json'), JSON.stringify({ files }))
  expect(() => assertPackedFiles(root, { sparse: true })).toThrow(
    /3 packed file\(s\) .*model-library\/files\/models\/kenney-a\.glb/,
  )
})

it('refuses to build without the pinned template data, and warns when it is being edited', () => {
  const root = tempDir('gladoffice-packed-files-')
  const pin = { pack: 'templates-1.tar.zst', files: 1 }
  writeFileSync(join(root, 'packs.json'), JSON.stringify({ snapshots: { templates: pin } }))
  const put = (rel: string, body: string) => {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), body)
  }
  put('packages/templates/templates/a.json', '{}')
  expect(() => assertPackedFiles(root, { sparse: true })).toThrow(/templates .*assets:fetch/)
  put('.cache/snapshots/templates', 'templates-1.tar.zst')
  expect(() => assertPackedFiles(root)).not.toThrow()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  put('.cache/snapshots/templates', 'edit abc')
  expect(() => assertPackedFiles(root)).not.toThrow()
  expect(warn).toHaveBeenCalledWith(expect.stringMatching(/templates.*edited/))
  warn.mockRestore()
})

it('a sparse build skips only the template pictures, never the fonts', () => {
  const root = tempDir('gladoffice-packed-files-')
  const files = {
    'packages/templates/assets/img/sea.webp': ['0', 3, 'img-1-01.tar'],
    'packages/fonts/hosted/manifest.json': ['0', 2, 'fonts-1-01.tar'],
  }
  writeFileSync(join(root, 'packs.json'), JSON.stringify({ files }))
  // the pictures are not checked out in a sparse worktree; the fonts still must be there
  expect(() => assertPackedFiles(root, { sparse: true })).toThrow(
    /1 packed file\(s\) .*manifest\.json/,
  )
  mkdirSync(join(root, 'packages/fonts/hosted'), { recursive: true })
  writeFileSync(join(root, 'packages/fonts/hosted/manifest.json'), '{}')
  expect(() => assertPackedFiles(root, { sparse: true })).not.toThrow()
  // strict by default
  expect(() => assertPackedFiles(root)).toThrow(/img\/sea\.webp/)
  // only GLADOFFICE_SPARSE_BUILD=1 marks a build sparse
  expect(sparseBuild({ GLADOFFICE_SPARSE_BUILD: '1' })).toBe(true)
  for (const value of [undefined, '', '0', 'true', 'yes'])
    expect(sparseBuild({ GLADOFFICE_SPARSE_BUILD: value })).toBe(false)
})
