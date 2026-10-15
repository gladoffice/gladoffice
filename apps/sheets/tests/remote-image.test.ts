// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'

import {
  isRemotePicture,
  keepRemotePicturesOut,
  remotePicturePlaceholder,
} from '../src/renderer/remote-image'

const HERE = 'https://gladoffice.org/sheets/index.html'

describe('IMAGE() pictures from other sites', () => {
  it('a picture on another site is remote', () => {
    expect(isRemotePicture('https://example.com/a.png', HERE)).toBe(true)
    expect(isRemotePicture('http://gladoffice.org/a.png', HERE)).toBe(true)
    expect(isRemotePicture('https://gladoffice.org:8443/a.png', HERE)).toBe(true)
    expect(isRemotePicture('//example.com/a.png', HERE)).toBe(true)
    // the URL parser drops a tab: still another site
    expect(isRemotePicture('ht\ttps://example.com/a.png', HERE)).toBe(true)
    expect(isRemotePicture('ftp://example.com/a.png', HERE)).toBe(true)
    // an address that does not parse is not loaded either
    expect(isRemotePicture('http://[bad', HERE)).toBe(true)
  })

  it('data, blob and same-origin pictures are not remote', () => {
    expect(isRemotePicture('data:image/png;base64,AAAA', HERE)).toBe(false)
    expect(isRemotePicture('blob:https://gladoffice.org/7f0e', HERE)).toBe(false)
    expect(isRemotePicture('https://gladoffice.org/a.png', HERE)).toBe(false)
    expect(isRemotePicture('/templates/a.webp', HERE)).toBe(false)
    expect(isRemotePicture('a.png', HERE)).toBe(false)
  })

  it('the placeholder is a picture that carries the note', () => {
    const url = remotePicturePlaceholder('Remote <picture> & "more"')
    expect(url.startsWith('data:image/svg+xml')).toBe(true)
    const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1))
    expect(svg).toContain('Remote &lt;picture&gt; &amp; &quot;more&quot;')
    // a natural size, so an IMAGE() without one gets a frame
    expect(svg).toMatch(/<svg [^>]*width="\d+" height="\d+"/)
    // nothing in it loads anything
    expect(svg).not.toMatch(/href|url\(|@import/)
    // wide scripts get a wider frame
    const width = (note: string) =>
      Number(/width="(\d+)"/.exec(decodeURIComponent(remotePicturePlaceholder(note)))![1])
    expect(width('图片未加载图片未加载')).toBeGreaterThan(width('abcdefghij'))
  })

  it('only remote IMAGE() sources are replaced', () => {
    const items = [
      { source: 'https://example.com/a.png', row: 0 },
      { source: 'data:image/png;base64,AAAA', row: 1 },
      { source: '/same-origin.png', row: 2 },
    ]
    expect(keepRemotePicturesOut(items, HERE, 'Remote picture not loaded')).toBe(1)
    expect(items[0]!.source).toBe(remotePicturePlaceholder('Remote picture not loaded'))
    expect(items[0]!.row).toBe(0)
    expect(items[1]!.source).toBe('data:image/png;base64,AAAA')
    expect(items[2]!.source).toBe('/same-origin.png')
  })
})
