// SPDX-License-Identifier: Apache-2.0
// The third-party licence list the CLI build writes (build.mjs, THIRD-PARTY-LICENSES.txt).
import { describe, expect, it } from 'vitest'
import { thirdPartyLicenses } from '../build.mjs'

describe('third-party licences', () => {
  it('the licence list skips inputs esbuild disabled', () => {
    // metafile keys are relative to packages/cli; esbuild writes a module it did not bundle
    // (a browser-field `false` mapping) as `(disabled):<path>`
    const text = thirdPartyLicenses({
      inputs: {
        '../../node_modules/esbuild/lib/main.js': {},
        '(disabled):../../node_modules/mediabunny/dist/modules/src/node.js': {},
        'src/cli.ts': {},
      },
    })
    expect(text).toMatch(/^esbuild@/m)
    expect(text).not.toContain('mediabunny')
  })

  it('the licence list adds the reviewed texts a package does not ship', () => {
    // harfbuzzjs ships the JS wrapper's licence; its WebAssembly is HarfBuzz (Old MIT) and
    // Emscripten's libraries (tools/web-notices/provenance.json)
    const text = thirdPartyLicenses({
      inputs: {
        '../../node_modules/harfbuzzjs/package.json': {},
        '../../node_modules/franc-min/index.js': {},
      },
    })
    expect(text).toContain('The harfbuzzjs project authors')
    expect(text).toContain('HarfBuzz is licensed under the so-called "Old MIT" license')
    expect(text).toContain('Titus Wormer')
    expect(text).not.toMatch(/^License: MIT$/m)
  })
})
