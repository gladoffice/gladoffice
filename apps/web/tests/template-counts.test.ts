// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { templateCounts } from '../src/template-counts'

it('template counts follow the editor each template opens in', () => {
  const index = ['presentation', 'presentation', 'website', 'mobile-app', 'poster', 'resume'].map(
    (category) => ({ category }),
  )
  expect(templateCounts(index)).toEqual({ slides: 2, web: 2, design: 2 })
})
