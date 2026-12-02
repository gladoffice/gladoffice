// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { decodeEntities } from '../src/parse-xml-text'
import { escapeXmlAttr, xmlParser } from '../src/xml-utils'

describe('attribute escaping', () => {
  it('escapeXmlAttr writes tab, line feed and carriage return as character references', () => {
    const value = 'a\tb\nc\r\nd & "e" <f>￾￿'
    const escaped = escapeXmlAttr(value)
    expect(escaped).toBe('a&#9;b&#xA;c&#xD;&#xA;d &amp; &quot;e&quot; &lt;f&gt;')
    expect(decodeEntities(escaped)).toBe('a\tb\nc\r\nd & "e" <f>')
    // a conforming parser keeps the referenced whitespace (raw whitespace becomes spaces)
    const parsed = xmlParser.parse(`<pic descr="${escapeXmlAttr('a\nb')}"/>`) as Array<
      Record<string, Record<string, string>>
    >
    expect(Object.values(parsed[0][':@'])[0]).toBe('a\nb')
  })
})
