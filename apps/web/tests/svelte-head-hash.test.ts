// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Budgets › Reproducible builds: a build does not depend on its folder.
import { compile } from 'svelte/compiler'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { withRelativeHeadHash } from '../config/svelte-head-hash'

const source = '<svelte:head><style>a { color: red }</style></svelte:head>'
const markerOf = (code: string) => /\$\.head\((?:'|")([0-9a-z]+)/.exec(code)?.[1]

describe('the svelte:head marker', () => {
  it("is the same for a component in two checkouts and follows the component's path", () => {
    const file = 'packages/artboard/src/components/panels/AnimatePanel.svelte'
    const build = (root: string, name: string) => {
      const filename = join(root, name)
      const code = compile(source, { filename, generate: 'client' }).js.code
      return withRelativeHeadHash(code, filename, root)
    }
    const one = markerOf(build('/home/a/checkout-one', file))
    expect(one).toMatch(/^[0-9a-z]+$/)
    expect(markerOf(build('/srv/other/checkout-two', file))).toBe(one)
    expect(markerOf(build('/home/a/checkout-one', 'packages/artboard/src/Other.svelte'))).not.toBe(
      one,
    )
  })

  it('is what Svelte writes when it is given the path inside the repository', () => {
    // the compiler's own marker for a file name is the hash the plugin writes for that path
    const own = compile(source, { filename: 'apps/a/B.svelte', generate: 'client' }).js.code
    const rewritten = withRelativeHeadHash(
      compile(source, { filename: '/x/apps/a/B.svelte', generate: 'client' }).js.code,
      '/x/apps/a/B.svelte',
      '/x',
    )
    expect(markerOf(rewritten)).toBe(markerOf(own))
  })
})
