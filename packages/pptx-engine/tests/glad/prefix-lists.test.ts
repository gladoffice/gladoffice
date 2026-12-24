// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { canonicalizeNsPrefixes } from '../../src/xml-utils'

it('a renamed prefix is renamed in the lists of markup compatibility too', () => {
  const P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
  const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
  const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main'
  const out = canonicalizeNsPrefixes(
    `<ns0:sld xmlns:ns0="${P}" xmlns:ns1="${MC}" xmlns:ns2="${P14}" xmlns:v9="urn:v9" ns1:Ignorable="v9 ns2">` +
      '<ns1:AlternateContent><ns1:Choice Requires="ns2"/></ns1:AlternateContent></ns0:sld>',
  )
  expect(out).toContain('mc:Ignorable="v9 p14"')
  expect(out).toContain('<mc:Choice Requires="p14"/>')
})
