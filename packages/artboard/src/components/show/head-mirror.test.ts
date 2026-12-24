// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The presenter pop-up's styles follow the page's (docs/spec/editors/presentation.md,
// Presenter view): only what changed is copied, so a new font rule never re-imports the
// stylesheets already there.
import { describe, expect, it } from 'vitest'
import { mirrorHead } from './head-mirror'

/** the pop-up head without its own title */
const styles = (d: Document) => [...d.head.querySelectorAll('style, link')]
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('presenter pop-up head mirror', () => {
  it('copies only the added or removed head nodes, and a changed style text', async () => {
    const page = document.implementation.createHTMLDocument('page')
    const popup = document.implementation.createHTMLDocument('popup')
    const a = page.createElement('style')
    a.textContent = '.a{}'
    const link = page.createElement('link')
    link.rel = 'stylesheet'
    link.href = 'x.css'
    page.head.append(a, page.createElement('meta'), link)
    const stop = mirrorHead(page, popup)
    expect(styles(popup).map((n) => n.tagName)).toEqual(['STYLE', 'LINK'])
    const [aCopy, linkCopy] = styles(popup)
    // a new font rule between the two: inserted in place, the others are the same nodes
    const font = page.createElement('style')
    font.textContent = '@font-face{}'
    a.after(font)
    await flush()
    expect(styles(popup).map((n) => n.textContent)).toEqual(['.a{}', '@font-face{}', ''])
    expect(styles(popup)[0]).toBe(aCopy)
    expect(styles(popup)[2]).toBe(linkCopy)
    // a style's text changes: that copy follows, in place
    a.textContent = '.a{color:red}'
    await flush()
    expect(styles(popup)[0]).toBe(aCopy)
    expect(aCopy!.textContent).toBe('.a{color:red}')
    // removed on the page: removed in the pop-up
    link.remove()
    await flush()
    expect(styles(popup)).toHaveLength(2)
    stop()
    page.head.append(page.createElement('style'))
    await flush()
    expect(styles(popup)).toHaveLength(2)
    // the same window drawn into again: its old copies make way, none twice
    mirrorHead(page, popup)()
    expect(styles(popup)).toHaveLength(3)
  })
})
