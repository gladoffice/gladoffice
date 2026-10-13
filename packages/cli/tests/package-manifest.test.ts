// SPDX-License-Identifier: Apache-2.0
// The published package installs only what the bundle leaves external (build.mjs):
// workspace packages are bundled, and the private ones are not on npm at all.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const here = join(__dirname, '..')
const manifest = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8')) as {
  dependencies?: Record<string, string>
}
const build = readFileSync(join(here, 'build.mjs'), 'utf8')
const external = JSON.parse(
  /external: (\[[^\]]*\])/.exec(build)![1]!.replaceAll("'", '"'),
) as string[]
const privateWorkspace = readdirSync(join(here, '..'))
  .map((dir) => {
    try {
      return JSON.parse(readFileSync(join(here, '..', dir, 'package.json'), 'utf8'))
    } catch {
      return undefined
    }
  })
  .filter((pkg) => pkg?.private)
  .map((pkg) => pkg.name as string)

describe('published manifest', () => {
  it('declares only the runtime dependencies the bundle leaves external', () => {
    const runtime = Object.keys(manifest.dependencies ?? {})
    expect(runtime.filter((name) => privateWorkspace.includes(name))).toEqual([])
    expect(runtime.sort()).toEqual([...external].sort())
  })
})
