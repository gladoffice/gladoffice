// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { openFb2 } from '../src/formats/epub'

it('reads mixed-case book markup, unquoted attributes, inline spaces and named entities', async () => {
  const book = openFb2(`<FB:FictionBook><BODY NAME=notes><p>Notes</p></BODY><Body>
    <Section><Title>Book &AMP; title</Title><P bare><B>First</B> <I>second</I>&NBSP;third<![CDATA[<&]]></SECTION>
    </Body></FB:FictionBook>`)
  expect(book.chapters).toEqual(['Book & title'])
  expect(await book.chapterText(0, async (html) => html)).toBe(
    '## Book & title\n\nFirst second third<&',
  )
})
