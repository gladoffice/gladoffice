// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Site footer: one footer for Home, the static pages and the style site.
import { render } from 'svelte/server'
import { JSDOM } from 'jsdom'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadShellComponents, type ShellComponents } from '../config/topbar-renderer'
import { GITHUB_REPO, siteFooterLinks, type SiteFooterProps } from '../src/site-footer'

const labels = {
  styles: 'Styles',
  knowledge: 'Knowledge',
  about: 'About',
  privacy: 'Privacy',
  licenses: 'Licenses',
}
let components: ShellComponents
beforeAll(async () => {
  components = await loadShellComponents()
}, 60_000)
const footer = (props: SiteFooterProps) =>
  JSDOM.fragment(render(components.SiteFooter, { props }).body).querySelector('footer')!

describe('site footer', () => {
  it('the site footer lists the logo, Styles, Knowledge, About, Privacy, Licenses and GitHub in that order', () => {
    const links = siteFooterLinks({
      labels,
      link: (target) => ({ href: `/${target}`, fileHref: `${target}.html` }),
      current: 'about',
    })
    expect(links.map((link) => link.id)).toEqual([
      'styles',
      'knowledge',
      'about',
      'privacy',
      'licenses',
      'github',
    ])
    expect(links.map((link) => link.label)).toEqual([
      'Styles',
      'Knowledge',
      'About',
      'Privacy',
      'Licenses',
      'GitHub',
    ])
    const el = footer({
      home: { label: 'GladOffice home', href: './', fileHref: 'index.html' },
      links,
      newTabHint: 'opens in a new tab',
    })
    const anchors = [...el.querySelectorAll('a')]
    // the logo first, with its wordmark
    expect(anchors[0]!.getAttribute('aria-label')).toBe('GladOffice home')
    expect(anchors[0]!.getAttribute('href')).toBe('./')
    expect(anchors[0]!.dataset.fileHref).toBe('index.html')
    expect(anchors[0]!.querySelector('.gladoffice-logo-word')).not.toBeNull()
    expect(anchors.slice(1).map((a) => a.textContent)).toEqual([
      'Styles',
      'Knowledge',
      'About',
      'Privacy',
      'Licenses',
      'GitHub',
    ])
    expect(anchors.filter((a) => a.getAttribute('aria-current') === 'page')).toEqual([anchors[3]])
    expect(anchors[1]!.dataset.fileHref).toBe('styles.html')
    expect(anchors[2]!.dataset.fileHref).toBe('knowledge.html')
    // only GitHub leaves the site, safely and described
    const hint = el.querySelector('.site-footer-hint')!
    expect(hint.textContent).toBe('opens in a new tab')
    for (const a of anchors.slice(0, -1)) expect(a.hasAttribute('target')).toBe(false)
    const github = anchors.at(-1)!
    expect(github.getAttribute('href')).toBe(GITHUB_REPO)
    expect(github.getAttribute('href')).toBe('https://github.com/gladoffice/gladoffice')
    expect(github.getAttribute('target')).toBe('_blank')
    expect(github.getAttribute('rel')).toBe('noopener noreferrer')
    expect(github.getAttribute('aria-describedby')).toBe(hint.id)
  })

  it('in a new tab every link opens in a new tab with the hint, the logo stays', () => {
    const el = footer({
      home: { label: 'GladOffice home', href: './', current: true },
      links: siteFooterLinks({
        labels,
        link: (target) => ({ href: target }),
        newTab: true,
      }),
      newTabHint: 'opens in a new tab',
    })
    const [logo, ...links] = [...el.querySelectorAll('a')]
    expect(logo!.getAttribute('aria-current')).toBe('page')
    expect(logo!.hasAttribute('target')).toBe(false)
    for (const a of links) {
      expect(a.getAttribute('target')).toBe('_blank')
      expect(a.getAttribute('rel')).toBe('noopener noreferrer')
      expect(a.getAttribute('aria-describedby')).toBe('site-footer-new-tab')
      expect(a.hasAttribute('aria-current')).toBe(false)
    }
  })
})
