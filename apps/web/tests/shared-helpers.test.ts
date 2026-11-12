// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sharedHelpers } from '../config/shared-helpers'

const repo = resolve(__dirname, '../../..')

describe('shared helpers in the svelte chunk', () => {
  it('the Trusted Types policy joins the svelte chunk with the other shared helpers, and none of them imports anything', () => {
    const files = [
      'packages/ui/src/scroll-into-view.ts',
      'packages/platform/src/yield-to-main.ts',
      'packages/platform/src/trusted-types.ts',
    ]
    for (const file of files) {
      expect(sharedHelpers.test(`/repo/${file}`)).toBe(true)
      expect(readFileSync(resolve(repo, file), 'utf8')).not.toMatch(/^\s*import\s[^'"]*['"]/m)
    }
    expect(sharedHelpers.test('/repo/packages/platform/src/trusted-types.test.ts')).toBe(false)
    expect(sharedHelpers.test('/repo/packages/platform/src/timed-worker.ts')).toBe(false)
  })
})
