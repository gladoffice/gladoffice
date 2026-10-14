// SPDX-License-Identifier: Apache-2.0
// Shareable template links (docs/spec/shell.md, Home › Templates › Links).
import { expect, it } from 'vitest'
import { readHashRoute, templateRoute } from '../src/file-kind'

it('template routes name a template or the gallery', () => {
  const route = (hash: string) => templateRoute(readHashRoute(hash))
  expect(route('#/templates/accra-vinyl-listening-astra150')).toEqual({
    id: 'accra-vinyl-listening-astra150',
  })
  expect(route('#/templates')).toEqual({})
  expect(route('#/templates/')).toEqual({})
  expect(route('#/templates/a%20b')).toEqual({ id: 'a b' })
  // tabs and Home are not template routes
  expect(route('#/home')).toBeUndefined()
  expect(route('#/2f6c1d0e-tab')).toBeUndefined()
  expect(route('#/templatesx')).toBeUndefined()
})
