// SPDX-License-Identifier: MIT
import { expect, it } from 'vitest'
import { SHELF_CATEGORIES } from '../scripts/shelf-core.mjs'

// docs/spec/shell.md, Home › Templates › Home strip
it('the Home strip starts with presentation, website and mobile app', () => {
  expect(SHELF_CATEGORIES).toEqual([
    'presentation',
    'website',
    'mobile-app',
    'social-post',
    'poster',
    'flyer',
    'resume',
    'invitation',
    'infographic',
    'business-card',
    'social-story',
    'certificate',
  ])
})
