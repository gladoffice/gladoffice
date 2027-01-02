// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md section 7: what an edit of a paragraph with a floating VML line keeps
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { parseDocx, saveDocx } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const LINE =
  '<w:pict><v:line style="position:absolute;z-index:1" from="0,9pt" to="90pt,9pt"/></w:pict>'
const t = (text: string) => `<w:t xml:space="preserve">${text}</w:t>`
const r = (inner: string) => `<w:r>${inner}</w:r>`
const note = (id: number, more = '') => `<w:footnoteReference${more} w:id="${id}"/>`

/** the words and the marks of a paragraph in their order, in one spelling */
const contentOf = (xml: string) =>
  [
    ...xml
      .replace(/<w:cr\/>/g, '<w:br/>')
      .replace(/<w:noBreakHyphen\/>/g, '<w:t>\u2011</w:t>')
      .replace(/<w:softHyphen\/>/g, '<w:t>\u00ad</w:t>')
      .matchAll(
        /<w:(?:t|delText|instrText)\b[^>]*>([^<]*)<|<(w:(?:tab|br|ptab|sym|pict|ruby|ins|del|hyperlink|fldSimple|bookmarkStart|bookmarkEnd|commentRangeStart|commentRangeEnd|commentReference|footnoteReference|endnoteReference)|m:oMath)\b(?:[^>]*?(w:(?:id|type|char|anchor|instr)="[^"]*"))?/g,
      ),
  ]
    .map(([, text, tag, attr]) => (tag ? `<${tag}${attr ? ` ${attr}` : ''}>` : text))
    .join('')

const KINDS: Record<string, string> = {
  'a note after words': r(t('Appendix') + note(1)),
  'an endnote before words': r('<w:endnoteReference w:id="1"/>' + t('after')),
  'words around two notes': r(t('a') + note(1) + t('b') + note(2) + t('c')),
  'a mark of its own after words': r(
    t('words') + note(1, ' w:customMarkFollows="1"') + '<w:t>*</w:t>',
  ),
  'a note after the line in its run': r(t('a') + LINE + t('b') + note(1)),
  'tabs and breaks': r(
    t('a') + '<w:tab/>' + t('b') + '<w:br/>' + t('c') + '<w:cr/><w:br w:type="page"/>' + t('d'),
  ),
  'a column break': r(t('a') + '<w:br w:type="column"/>' + t('b')),
  'hyphens and a symbol': r(
    t('a') +
      '<w:noBreakHyphen/>' +
      t('b') +
      '<w:softHyphen/><w:sym w:font="Wingdings" w:char="F04A"/>',
  ),
  'a positional tab': r(
    t('a') + '<w:ptab w:relativeTo="margin" w:alignment="right" w:leader="none"/>' + t('b'),
  ),
  'words around the line': r(t('before') + LINE + t('after')),
  'a field':
    r(t('p ') + '<w:fldChar w:fldCharType="begin"/>') +
    r('<w:instrText xml:space="preserve"> PAGE </w:instrText>') +
    r('<w:fldChar w:fldCharType="separate"/>') +
    r(t('3')) +
    r('<w:fldChar w:fldCharType="end"/>' + t(' end')),
  'a simple field': `<w:fldSimple w:instr=" PAGE ">${r(t('3'))}</w:fldSimple>`,
  'a bookmark and a link':
    '<w:bookmarkStart w:id="5" w:name="mark"/>' +
    `<w:hyperlink w:anchor="mark">${r(t('link') + note(1))}</w:hyperlink><w:bookmarkEnd w:id="5"/>`,
  'tracked words with a note':
    `<w:ins w:id="7" w:author="A">${r(t('in') + note(1))}</w:ins>` +
    `<w:del w:id="8" w:author="A">${r('<w:delText>out</w:delText>' + note(2))}</w:del>`,
  'an equation': `<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>${r(t('word'))}`,
}

it.each(Object.entries(KINDS))(
  'an edit beside a floating VML line keeps %s, or the paragraph is protected',
  async (_, kind) => {
    const paragraph = `<w:p>${r(t('Hi'))}${r(LINE)}${kind}</w:p>`
    const doc = await parseDocx(await buildDocx({ bodyXml: paragraph }))
    const block = doc.blocks[0]!
    if (block.type !== 'paragraph') return
    const runs = block.runs!.map((run) => (run.text.startsWith('Hi') ? { ...run } : run))
    runs[0] = { ...runs[0]!, text: runs[0]!.text.replace('Hi', 'Ho') }
    const saved = await saveDocx(doc, [{ kind: 'generated', block: { type: 'paragraph', runs } }])
    const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
    const out = /<w:p[ >][\s\S]*<\/w:p>/.exec(xml)![0]
    expect(contentOf(out)).toBe(contentOf(paragraph).replace('Hi', 'Ho'))
  },
)

it('a comment keeps its words beside a floating VML line', async () => {
  const words = `<w:commentRangeStart w:id="0"/>${r(t('said'))}<w:commentRangeEnd w:id="0"/>`
  const bodyXml = `<w:p>${r(t('Hi'))}${r(LINE)}${words}${r('<w:commentReference w:id="0"/>')}</w:p>`
  const doc = await parseDocx(
    await buildDocx({
      bodyXml,
      extraRels:
        '<Relationship Id="rIdC" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>',
      extraParts: [
        {
          path: 'word/comments.xml',
          xml:
            '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
            `<w:comment w:id="0" w:author="A"><w:p>${r(t('why'))}</w:p></w:comment></w:comments>`,
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
        },
      ],
    }),
  )
  const runs = doc.blocks[0]!.runs!
  expect(runs.find((run) => run.text === 'said')?.commentIds).toEqual(['0'])
  runs[0] = { ...runs[0]!, text: 'Ho' }
  const saved = await saveDocx(doc, [{ kind: 'generated', block: { type: 'paragraph', runs } }])
  const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
  expect(contentOf(xml)).toBe(contentOf(bodyXml).replace('Hi', 'Ho'))
})
