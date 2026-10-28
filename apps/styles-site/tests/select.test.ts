// SPDX-License-Identifier: Apache-2.0
// The hero of a style page (docs/spec/styles-site.md, Live preview).
import { expect, it } from 'vitest'
import { pickHeroes } from '../src/lib/select.mjs'

const t = (id: string, category: string, styles: string[]) => ({ id, category, styles })

it('the hero is the website that lists the style earliest, else a poster or another template', () => {
  const heroes = pickHeroes(
    ['ink', 'neon', 'gig-poster', 'none'],
    [
      t('site-b', 'website', ['neon', 'ink']),
      t('site-a', 'website', ['ink']),
      t('deck', 'presentation', ['neon']),
      t('poster', 'poster', ['gig-poster']),
      t('site-g', 'website', ['gig-poster']),
      t('flyer', 'flyer', ['gig-poster']),
    ],
  )
  expect(heroes.get('ink')).toEqual({ kind: 'site', id: 'site-a' })
  expect(heroes.get('neon')).toEqual({ kind: 'site', id: 'site-b' })
  // gig-poster is poster-only by rule: its poster, even with a website listing it
  expect(heroes.get('gig-poster')).toEqual({ kind: 'render', id: 'poster' })
  expect(heroes.has('none')).toBe(false)
  // no website: the first template of the fallback categories
  expect(pickHeroes(['x'], [t('d', 'presentation', ['x']), t('p', 'poster', ['x'])]).get('x')).toEqual(
    { kind: 'render', id: 'p' },
  )
})

it('a website template already shown by another style is used only when none is left', () => {
  const heroes = pickHeroes(
    ['a', 'b', 'c'],
    [t('s1', 'website', ['a', 'b']), t('s2', 'website', ['b']), t('s3', 'website', ['c', 'a'])],
  )
  expect(heroes.get('a')).toEqual({ kind: 'site', id: 's1' })
  // s1 is taken: b shows its other website
  expect(heroes.get('b')).toEqual({ kind: 'site', id: 's2' })
  expect(heroes.get('c')).toEqual({ kind: 'site', id: 's3' })
  // only one website for two styles: both show it
  const shared = pickHeroes(['a', 'b'], [t('s1', 'website', ['a', 'b'])])
  expect(shared.get('b')).toEqual({ kind: 'site', id: 's1' })
})

it('a new website template is picked up without a code change', () => {
  const before = [t('deck', 'presentation', ['editorial'])]
  expect(pickHeroes(['editorial'], before).get('editorial')).toEqual({ kind: 'render', id: 'deck' })
  const after = [...before, t('website-new', 'website', ['editorial'])]
  expect(pickHeroes(['editorial'], after).get('editorial')).toEqual({
    kind: 'site',
    id: 'website-new',
  })
})
