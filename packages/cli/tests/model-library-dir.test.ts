// SPDX-License-Identifier: Apache-2.0
// Where the CLI finds the fetched model library (docs/spec/scene3d.md, AI and outside
// agents): the checkout's packages/model-library/files, from src/ (tests, a dev run) and
// from the bundle's dist/ alike.
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { modelLibraryDir } from '../src/resources'

const cli = resolve(fileURLToPath(new URL('..', import.meta.url)))
const files = resolve(cli, '..', 'model-library', 'files')

describe('model library files', () => {
  it('the CLI finds the model library from its sources and from its bundle', () => {
    expect(modelLibraryDir(join(cli, 'src'))).toBe(files)
    expect(modelLibraryDir(join(cli, 'dist'))).toBe(files)
    // a module one folder deeper (src/formats/) is not a layout: the package root decides
    expect(modelLibraryDir()).toBe(files)
    // an installed package outside a checkout has no library
    expect(modelLibraryDir('/opt/gladoffice/dist')).toBeUndefined()
  })
})
