// SPDX-License-Identifier: Apache-2.0
// docs/spec/desktop.md, Web-only features; docs/spec/mobile.md: the apps carry the heavy files.
import { afterEach, expect, it, vi } from 'vitest'

const host = vi.hoisted(() => ({ app: undefined as 'desktop' | 'mobile' | undefined }))
vi.mock('@gladoffice/platform', () => ({
  platform: {
    get app() {
      return host.app
    },
  },
}))

import { filesInApp } from '../src/in-app'

afterEach(() => {
  host.app = undefined
})

it('the heavy files are in the app in the desktop and mobile apps, not in a browser', () => {
  expect(filesInApp()).toBe(false)
  host.app = 'desktop'
  expect(filesInApp()).toBe(true)
  host.app = 'mobile'
  expect(filesInApp()).toBe(true)
})
