// SPDX-License-Identifier: MIT
import { describe, expect, it } from 'vitest'
import { activeTopbarLink, navStateProblems, pageBoxes, topbarLinks } from '../scripts/validate-rules.mjs'

// a two-page site whose topbar links to pages and to sections (an imported site)
const link = (id: string, x: number, to: Record<string, string>, active = false) => ({
  id,
  type: 'text',
  role: 'nav',
  x,
  y: 20,
  width: 80,
  height: 20,
  fontSize: 14,
  text: id,
  link: to,
  navState: { style: 'bar', ...(active ? { active: true } : {}) },
})
const section = (id: string, y: number) => ({
  id,
  type: 'group',
  section: id === 'visit' ? 'footer' : 'features',
  x: 0,
  y,
  width: 1440,
  height: 400,
  children: [],
})
const site = (activeOn: Record<string, string>) => ({
  category: 'website',
  pages: ['home', 'work'].map((pid) => ({
    id: pid,
    elements: [
      section(pid === 'home' ? 'hero' : 'pieces', 0),
      section(pid === 'home' ? 'story' : 'glazes', 400),
      section('visit', 800),
      {
        id: 'top',
        type: 'group',
        x: 0,
        y: 0,
        width: 1440,
        height: 60,
        children: [
          link('nav-work', 100, { page: 'work' }, activeOn[pid] === 'nav-work'),
          link('nav-glazes', 200, { page: 'work', element: 'glazes' }, activeOn[pid] === 'nav-glazes'),
          link('nav-story', 300, { page: 'home', element: 'story' }, activeOn[pid] === 'nav-story'),
          link('nav-visit', 400, { page: 'home', element: 'visit' }, activeOn[pid] === 'nav-visit'),
        ],
      },
    ],
  })),
})

describe('website nav states (docs/spec/motion.md, 9.30)', () => {
  it('every topbar link to a page or a section takes a nav state', () => {
    const t = site({ home: 'nav-story', work: 'nav-work' })
    expect(topbarLinks(t.pages[0]!).map((l) => l.id)).toEqual(['nav-work', 'nav-glazes', 'nav-story', 'nav-visit'])
    const bare = structuredClone(t)
    delete (bare.pages[1]!.elements[3] as any).children[1].navState
    expect(navStateProblems(bare)).toEqual(['page work nav-glazes: a topbar link needs a navState'])
  })

  it('the active link is the first to its own page, not to its footer', () => {
    const t = site({ home: 'nav-story', work: 'nav-work' })
    const [home, work] = t.pages
    const active = (p: typeof home) => activeTopbarLink(t, p!, topbarLinks(p!), pageBoxes(p!))?.id
    expect(active(home)).toBe('nav-story')
    expect(active(work)).toBe('nav-work')
    expect(navStateProblems(t)).toEqual([])
    // the footer section is on every page: its link is never the active one
    expect(navStateProblems(site({ home: 'nav-visit', work: 'nav-work' }))).toEqual([
      'page home nav-story: navState.active must mark the first link to its own page, only it',
      'page home nav-visit: navState.active must mark the first link to its own page, only it',
    ])
  })
})
