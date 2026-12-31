// SPDX-License-Identifier: Apache-2.0
import { beforeEach, expect, it, vi } from 'vitest'
import { knownSites, rememberSite } from '../src/known-sites'
import { removeLocalPref, writeLocalPref } from '../src/local-pref'

const KEY = 'gladoffice.content.sites'
beforeEach(() => removeLocalPref(KEY))

it('websites are remembered once, the last one first, with the name they had', () => {
  vi.spyOn(Date, 'now').mockReturnValueOnce(1).mockReturnValueOnce(2).mockReturnValueOnce(3)
  rememberSite({ repository: 'ada/bakery', name: 'Bakery', address: 'https://a.example/' })
  rememberSite({ repository: 'ada/shop', branch: 'main' })
  // published again: its name is not known there
  rememberSite({ repository: 'Ada/bakery' })
  expect(knownSites()).toEqual([
    { repository: 'Ada/bakery', name: 'Bakery', address: 'https://a.example/', at: 3 },
    { repository: 'ada/shop', branch: 'main', at: 2 },
  ])
  for (let i = 0; i < 30; i++) rememberSite({ repository: `ada/${i}` })
  expect(knownSites()).toHaveLength(20)
})

it('a damaged list is an empty one', () => {
  for (const text of ['{', '{}', '[{ "repository": "../x", "at": 1 }]']) {
    writeLocalPref(KEY, text)
    expect(knownSites()).toEqual([])
  }
})
