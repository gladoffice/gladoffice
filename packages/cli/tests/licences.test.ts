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
})
