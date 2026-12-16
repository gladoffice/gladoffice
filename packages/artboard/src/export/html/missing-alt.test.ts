// SPDX-License-Identifier: Apache-2.0
// The website export's missing-alt notice (docs/spec/editors/website-app.md, Semantic HTML export).
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createGroup,
  createImage,
  createPage,
  createText,
} from '../../utils/factory'
import { missingAlt, missingAltList } from './missing-alt'

function site() {
  const doc = createDocument({ width: 1440, height: 900 })
  doc.kind = 'site'
  doc.pages = [
    { ...createPage(), name: 'Home' },
    { ...createPage(), name: 'About' },
  ]
  return doc
}

describe('missing alt text', () => {
  it('pictures without alt text are listed, decorative and automatic ones are not', () => {
    const doc = site()
    doc.pages[0]!.elements = [
      createImage({ name: 'Harbour photo' }),
      createImage({ alt: '' }),
      createImage({ alt: 'Boats at dawn' }),
      createImage({ role: 'logo' }),
      createImage({ role: 'icon' }),
      createImage({ deco: 'ornament' as never }),
      createImage({ hidden: true }),
      createImage({ generated: { kind: 'qr', text: 'https://example.com' } as never }),
    ]
    doc.pages[1]!.elements = [
      createGroup({ children: [createImage({ name: '  ' })] }),
      // the export writes these alts itself: a figure's caption, a link's destination, and
      // nothing at all inside a decorative group
      createGroup({
        children: [
          createImage({ role: 'picture', name: 'Captioned' }),
          createText({ role: 'caption', text: 'The harbour at dawn' }),
        ],
      }),
      createImage({ name: 'Linked', link: { url: 'https://example.com/' } }),
      createGroup({ deco: 'ornament' as never, children: [createImage({ name: 'Ornament' })] }),
    ]
    const found = missingAlt(doc)
    expect(found).toEqual([
      { page: 0, pageName: 'Home', name: 'Harbour photo' },
      { page: 1, pageName: 'About', name: '' },
    ])
    expect(missingAltList(found, 'Picture', (n) => `${n} more`)).toBe(
      'Home: Harbour photo, About: Picture',
    )
    expect(missingAltList(found, 'Picture', (n) => `${n} more`, 1)).toBe(
      'Home: Harbour photo, 1 more',
    )

    // only a website's export writes alt text from the roles
    doc.kind = 'design'
    expect(missingAlt(doc)).toEqual([])
  })
})
