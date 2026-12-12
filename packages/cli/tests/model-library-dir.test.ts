// SPDX-License-Identifier: Apache-2.0
// Where the CLI finds the fetched model library (docs/spec/scene3d.md, AI and outside
// agents): the checkout's packages/model-library/files, from src/ (tests, a dev run) and
// from the bundle's dist/ alike.
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { modelLibraryDir } from '../src/resources'
import { run, tempDir } from './helpers'

vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: false,
}))

const cli = resolve(fileURLToPath(new URL('..', import.meta.url)))
const files = resolve(cli, '..', 'model-library', 'files')

describe('model library files', () => {
  it('the CLI finds the model library from its sources and from its bundle', () => {
    expect(modelLibraryDir(join(cli, 'src'))).toBe(files)
    expect(modelLibraryDir(join(cli, 'dist'))).toBe(files)
    // a module one folder deeper (src/formats/) is not a layout: the package root decides
    expect(modelLibraryDir()).toBe(files)
    // an installed package outside a checkout has no library
    expect(modelLibraryDir('/opt/gladoffice/dist', {})).toBeUndefined()
    // a copied dist/ finds it through GLADOFFICE_MODEL_LIBRARY
    expect(
      modelLibraryDir('/opt/gladoffice/dist', { GLADOFFICE_MODEL_LIBRARY: '/srv/models' }),
    ).toBe('/srv/models')
  })

  it('the library errors name the variable that points to the library', async () => {
    const dir = tempDir()
    const r = await run(['model3d', 'search', 'chair', '--json'], {
      env: { ...process.env, GLADOFFICE_MODEL_LIBRARY: join(dir, 'none') },
    })
    expect(r.json()).toMatchObject({ code: 'unavailable', detail: { needs: 'library:models' } })
    expect(r.json().detail.install_hint).toContain('GLADOFFICE_MODEL_LIBRARY')
  })
})
