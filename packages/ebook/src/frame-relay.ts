// SPDX-License-Identifier: Apache-2.0
/**
 * In-book links for a page where no listener runs: WebKit calls no event listener inside a
 * frame sandboxed without scripts, so foliate-js's click handler never sees a link. Each
 * link then points at a fragment of the page itself, which navigates nowhere, and the
 * viewer reads the page's address from outside (docs/spec/viewers.md, E-book).
 */

const XLINK = 'http://www.w3.org/1999/xlink'
const PREFIX = '#gladoffice-link-'

/** whether a listener added from the shell runs in `doc` (false in WebKit's sandboxed page) */
export function listenersRun(doc: Document): boolean {
  let ran = false
  const probe = () => (ran = true)
  doc.addEventListener('gladoffice-probe', probe)
  doc.dispatchEvent(new Event('gladoffice-probe'))
  doc.removeEventListener('gladoffice-probe', probe)
  return ran
}

export interface LinkRelay {
  /** the link clicked since the last call, its fragment cleared; null when none */
  clicked(): { a: Element; href: string } | null
}

/** points every link of `doc` at `#gladoffice-link-N` and returns the relay to read clicks */
export function relayLinks(doc: Document): LinkRelay {
  const links: { a: Element; href: string }[] = []
  for (const a of doc.querySelectorAll('a, area')) {
    const href = a.getAttribute('href') ?? a.getAttributeNS(XLINK, 'href')
    if (href === null) continue
    a.removeAttributeNS(XLINK, 'href')
    a.setAttribute('href', PREFIX + links.length)
    links.push({ a, href })
  }
  return {
    clicked() {
      const location = doc.defaultView?.location
      if (!location?.hash.startsWith(PREFIX)) return null
      const link = links[Number(location.hash.slice(PREFIX.length))]
      if (!link) return null
      doc.defaultView!.history.replaceState(null, '', location.href.replace(/#.*$/, ''))
      return link
    },
  }
}
