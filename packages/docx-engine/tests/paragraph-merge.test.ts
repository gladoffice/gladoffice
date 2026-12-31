// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-source-roundtrip.md, An edited paragraph
import { describe, expect, it } from 'vitest'
import { editedParagraph, mergeParagraph, overParagraph } from '../src/glad/paragraph-merge'

const p = (inner: string, pPr = '') => `<w:p>${pPr}${inner}</w:p>`
const r = (text: string, rPr = '') =>
  `<w:r>${rPr && `<w:rPr>${rPr}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`
const del = (text: string) =>
  `<w:del w:id="7" w:author="Ann"><w:r><w:delText xml:space="preserve">${text}</w:delText></w:r></w:del>`
const field = (code: string, result: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve">${code}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
const mark = (id: string, name: string) => [
  `<w:bookmarkStart w:id="${id}" w:name="${name}"/>`,
  `<w:bookmarkEnd w:id="${id}"/>`,
]
const [a, z] = mark('3', 'here')
const PROOF = '<w:proofErr w:type="spellStart"/>'

describe('an edited paragraph keeps its original XML', () => {
  it('nothing edited: the same bytes', () => {
    const own = `<w:p w:rsidR="001">  <w:pPr><w:jc w:val="center"/></w:pPr>${PROOF}<w:r w:rsidRPr="002"><w:t> A&amp;b </w:t><w:br/></w:r></w:p>`
    const was = `<w:p><w:r><w:t xml:space="preserve">A&amp;b</w:t><w:br/></w:r></w:p>`
    expect(mergeParagraph(own, was, was)).toBe(own)
  })

  it('a typed letter goes in, and every other byte stays', () => {
    const own = `<w:p w:rsidR="001">${PROOF}<w:r w:rsidRPr="002"><w:t>Dear</w:t></w:r>${a}${r(' Ann')}${z}</w:p>`
    const out = mergeParagraph(own, p(a + r('Dear Ann') + z), p(a + r('Dear Anne') + z))
    expect(out).toBe(own.replace(' Ann<', ' Anne<'))
  })

  it('a space typed at the end of a run is written as one that shows', () => {
    const own = p('<w:r><w:t>Dear</w:t></w:r>')
    expect(mergeParagraph(own, p(r('Dear')), p(r('Dear ')))).toBe(p(r('Dear ')))
  })

  it('formatting only: text and what stands in it stay, the look changes', () => {
    const own = p(
      `<w:r w:rsidR="9"><w:t>one</w:t></w:r>${a}${PROOF}<w:r w:rsidR="9"><w:t>two</w:t></w:r>${z}`,
    )
    const out = mergeParagraph(own, p(a + r('onetwo') + z), p(a + r('onetwo', '<w:b/>') + z))
    expect(out).toBe(p(`${r('one', '<w:b/>')}${a}${PROOF}${r('two', '<w:b/>')}${z}`))
  })

  describe('a tab the file has as a character of its text, which the writer writes as an element', () => {
    const text = (inner: string) => `<w:t xml:space="preserve">${inner}</w:t>`
    const own = p(r('one\ttwo'))
    const was = p(`<w:r>${text('one')}<w:tab/>${text('two')}</w:r>`)

    it.each([
      ['a tab', '<w:tab/>'],
      ['a line break', '<w:br/>'],
    ])('%s typed beside it stands beside the text, not in it', (_name, typed) => {
      const now = was.replace('<w:tab/>', `<w:tab/>${typed}`)
      expect(mergeParagraph(own, was, now)).toBe(
        p(`<w:r>${text('one\t')}${typed}${text('two')}</w:r>`),
      )
    })

    it('a letter typed beside it is text', () => {
      const now = was.replace('>two<', '>a two<')
      expect(mergeParagraph(own, was, now)).toBe(p(r('one\ta two')))
    })

    it('stays a tab when it is made bold', () => {
      const now = p(`<w:r><w:rPr><w:b/></w:rPr>${text('one')}<w:tab/>${text('two')}</w:r>`)
      expect(editedParagraph(own, was, now)).toBe(now)
    })
  })

  it('a change of case is text in place of text', () => {
    const own = p(`${PROOF}<w:r w:rsidR="9"><w:t>dear</w:t></w:r>`)
    const out = mergeParagraph(own, p(r('dear')), p(r('DEAR')))
    expect(out).toBe(p(`${PROOF}<w:r w:rsidR="9"><w:t>DEAR</w:t></w:r>`))
  })

  describe('deleted text never stays in the bytes', () => {
    const beside: Record<string, [string, string, string]> = {
      'a bookmark': [a!, '', z!],
      'a permission range': [
        '<w:permStart w:id="5" w:edGrp="everyone"/>',
        '',
        '<w:permEnd w:id="5"/>',
      ],
      'a proofing mark': [PROOF, PROOF, '<w:proofErr w:type="spellEnd"/>'],
      'a field begun in an earlier paragraph': [
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r>',
        '',
        '<w:r><w:fldChar w:fldCharType="end"/></w:r>',
      ],
      'an object the reader does not know': ['', '<w:r><w:unknown w:val="1"/></w:r>', ''],
    }
    for (const [name, [open, inside, close]] of Object.entries(beside))
      it(`beside ${name}`, () => {
        const own = p(
          `<w:r><w:t>Keep</w:t></w:r>${open}<w:r><w:t>sec</w:t></w:r>${inside}<w:r><w:t>ret</w:t></w:r>${close}`,
        )
        const out = mergeParagraph(own, p(r('Keepsecret')), p(r('Keep')))!
        expect(out).toBe(p(`<w:r><w:t>Keep</w:t></w:r>${open}${close}`))
      })

    it('in a comment, which stays at its place, or goes with its text to another paragraph', () => {
      const c = [
        '<w:commentRangeStart w:id="1"/>',
        '<w:commentRangeEnd w:id="1"/><w:r><w:commentReference w:id="1"/></w:r>',
      ]
      const own = p(`${r('Keep')}${c[0]}${r('secret')}${c[1]}`)
      expect(mergeParagraph(own, own, p(r('Keep')))).toBe(p(`${r('Keep')}${c.join('')}`))
      expect(mergeParagraph(own, own, p(r('Keep')), new Set(['1']))).toBe(p(r('Keep')))
    })

    it('a new field between two words keeps the spaces of its code', () => {
      const own = p(r('Dear ok.'))
      const now = p(r('Dear ') + field(' MERGEFIELD Name ', r('Ann')) + r('ok.'))
      expect(mergeParagraph(own, own, now)).toContain('> MERGEFIELD Name </w:instrText>')
    })

    it('text typed beside a field has a run of its own', () => {
      const own = p(field(' MERGEFIELD Name ', r('Ann')))
      const now = p(r('Z') + field(' MERGEFIELD Name ', r('Ann')) + r('!'))
      expect(mergeParagraph(own, own, now)).toBe(now)
    })

    it('in a field: the whole field', () => {
      const own = p(
        `${r('Keep ')}<w:fldSimple w:instr=" AUTHOR "><w:r><w:t>Ann</w:t></w:r></w:fldSimple>`,
      )
      const was = p(r('Keep ') + field(' AUTHOR ', r('Ann')))
      expect(mergeParagraph(own, was, p(r('Keep ')))).toBe(p(r('Keep ')))
    })

    it('Accept All: the tracked deletion goes, Reject All: its text is text again', () => {
      const own = p(`${PROOF}${r('Keep')}${del('secret')}${a}${r('.')}${z}`)
      const was = p(`${a}${r('Keep')}${del('secret')}${r('.')}${z}`)
      expect(mergeParagraph(own, was, p(`${a}${r('Keep.')}${z}`))).toBe(
        p(`${PROOF}${r('Keep')}${a}${r('.')}${z}`),
      )
      expect(mergeParagraph(own, was, p(`${a}${r('Keepsecret.')}${z}`))).toBe(
        p(`${PROOF}${r('Keep')}${r('secret')}${a}${r('.')}${z}`),
      )
    })
  })

  it('a tracked deletion is not one: the text stays, marked', () => {
    const own = p(`${r('Keep')}${a}<w:r w:rsidR="9"><w:t>text</w:t></w:r>${z}`)
    const out = mergeParagraph(own, p(a + r('Keeptext') + z), p(a + r('Keep') + del('text') + z))
    expect(out).toBe(p(`${r('Keep')}${a}${del('text')}${z}`))
  })

  it('a simple field stays one when its result is edited', () => {
    const own = p(
      '<w:fldSimple w:instr=" AUTHOR "><w:r><w:rPr><w:noProof/></w:rPr><w:t>Ann</w:t></w:r></w:fldSimple>',
    )
    const [was, now] = ['Ann', 'Anne'].map((s) => p(field(' AUTHOR ', r(s, '<w:noProof/>'))))
    expect(mergeParagraph(own, was!, now!)).toBe(own.replace('<w:t>Ann', '<w:t>Anne'))
  })

  it('a simple field that other text parts is not merged', () => {
    const own = p('<w:fldSimple w:instr=" AUTHOR "><w:r><w:t>Anne</w:t></w:r></w:fldSimple>')
    const [an, ne] = ['An', 'ne'].map((s) => field(' AUTHOR ', r(s)))
    expect(mergeParagraph(own, p(field(' AUTHOR ', r('Anne'))), p(an + r('x') + ne))).toBeNull()
  })

  it('a field deleted with Track Changes, or put in a link, keeps the spaces of its code', () => {
    const was = p(r('a ') + field(' REF Total \\h ', r('9')) + r(' b'))
    const own = was.replace('<w:p>', `<w:p>${PROOF}`)
    const inside = field(' REF Total \\h ', r('9'))
    const deleted = inside.replace(/w:(t|instrText)\b/g, (_, name) =>
      name === 't' ? 'w:delText' : 'w:delInstrText',
    )
    for (const now of [
      `<w:del w:id="1" w:author="A">${deleted}</w:del>`,
      `<w:hyperlink r:id="rId9">${inside}</w:hyperlink>`,
    ])
      expect(mergeParagraph(own, was, p(r('a ') + now + r(' b')))).toMatch(
        /nstrText[^>]*> REF Total \\h </,
      )
  })

  it('a link kept as a field: a letter typed in it goes in, a link taken away is not merged', () => {
    const own = p(field(' HYPERLINK "https://a.example" ', r('site')))
    const link = (s: string) => p(`<w:hyperlink r:id="rId9">${r(s)}</w:hyperlink>`)
    expect(mergeParagraph(own, link('site'), link('sites'))).toBe(own.replace('site<', 'sites<'))
    expect(mergeParagraph(own, link('site'), p(r('site')))).toBeNull()
    expect(mergeParagraph(own, link('site'), p(''))).toBeNull()
  })

  it('the paragraph properties change alone', () => {
    const own = p(
      `${PROOF}<w:r w:rsidR="9"><w:t>text</w:t></w:r>`,
      '<w:pPr><w:jc w:val="left"/></w:pPr>',
    )
    const now = p(r('text'), '<w:pPr><w:jc w:val="right"/></w:pPr>')
    expect(mergeParagraph(own, p(r('text'), '<w:pPr><w:jc w:val="left"/></w:pPr>'), now)).toBe(
      own.replace('left', 'right'),
    )
    // written once, whatever stands before them
    const was = p(r('text'), '<w:pPr><w:jc w:val="left"/></w:pPr>')
    expect(mergeParagraph(own.replace('<w:pPr>', '\n  <w:pPr>'), was, now)).toBe(
      own.replace('left', 'right'),
    )
    expect(mergeParagraph(own.replace('<w:pPr>', '<!-- x --><w:pPr>'), was, now)).toBeNull()
  })

  it('another picture, and a new size of the same one, take the place of the old bytes', () => {
    const pic = (cx: number) => `<w:r><w:drawing><wp:extent cx="${cx}"/></w:drawing></w:r>`
    const own = p(`${PROOF}${r('A')}${pic(1)}${r('B')}`)
    expect(mergeParagraph(own, p(r('A') + pic(1) + r('B')), p(r('A') + pic(2) + r('B')))).toBe(
      own.replace('cx="1"', 'cx="2"'),
    )
  })

  describe('an original that cannot be merged is written over, with what only it has at the ends', () => {
    // a comment before its properties, as no writer of Word files makes
    const odd = (inner: string) => `<w:p w:rsidR="7"><!-- x --><w:pPr/>${inner}</w:p>`
    const over = (inner: string, was: string, now: string, carried?: Set<string>) => {
      expect(mergeParagraph(odd(inner), p(was), p(now), carried)).toBeNull()
      return overParagraph(odd(inner), p(was), p(now), carried)
    }
    const full = (inner: string) => `<w:p w:rsidR="7">${inner}</w:p>`

    it('ranges, with their own ids', () => {
      const perm = ['<w:permStart w:id="8"/>', '<w:permEnd w:id="8"/>']
      expect(over(r('a') + perm[0] + z + r('b'), r('ab'), r('abc'))).toBe(
        full(perm[0] + r('abc') + z),
      )
      // one the writer writes has another id
      const [a2, z2] = mark('9', 'here')
      expect(over(r('b') + a + r('c'), a2 + r('bc') + z2, a2 + r('bcd') + z2)).toBe(
        full(a + r('bcd')),
      )
    })
    it('a bookmark taken away does not come back', () => {
      const [a2, z2] = mark('9', 'here')
      expect(over(a + r('b') + z, a2 + r('b') + z2, r('bc'))).toBe(full(r('bc')))
    })
    it('a comment stays unless another paragraph has it', () => {
      const [from, to] = ['Start', 'End'].map((end) => `<w:commentRange${end} w:id="2"/>`)
      const ref = '<w:r><w:rPr><w:rStyle w:val="R"/></w:rPr><w:commentReference w:id="2"/></w:r>'
      const noted = from + r('b') + to + ref
      expect(over(noted, noted, r('c'))).toBe(full(from + r('c') + to + ref))
      expect(over(noted, noted, r('c'), new Set(['2']))).toBe(full(r('c')))
    })
    it('the parts of a field of another paragraph, once', () => {
      const [code, separate, end] = [
        '<w:r><w:instrText>IF 1</w:instrText></w:r>',
        '<w:r><w:fldChar w:fldCharType="separate"/></w:r>',
        '<w:r><w:fldChar w:fldCharType="end"/></w:r>',
      ]
      expect(over(code + separate + r('b') + end, r('b'), r('bc'))).toBe(
        full(code + separate + r('bc') + end),
      )
      expect(over(r('b') + end, r('b') + end, r('bc') + end)).toBe(full(r('bc') + end))
    })
    it('a control with nothing in it, and an object the reader does not show', () => {
      const empty = '<w:sdt><w:sdtPr/><w:sdtContent></w:sdtContent></w:sdt>'
      const shape = '<w:r><w:pict><v:rect/></w:pict></w:r>'
      expect(over(empty + shape + r('b'), r('b'), r('bc'))).toBe(full(r('bc') + empty + shape))
      // not when the text is not the one opened: the object may be one the person deleted
      expect(over(shape + r('other'), r('b'), r('bc'))).toBe(full(r('bc')))
    })
  })

  describe('new content joins only a run of nothing but text', () => {
    const number = field(' NUMPAGES ', r('3'))
    it('a mark at the end stands behind a field put there, not in it', () => {
      const own = p(r('Page') + z)
      const out = mergeParagraph(own, p(r('Page')), p(r('Page of ') + number))
      expect(out).toBe(p(r('Page of ') + number + z))
    })
    it('letters typed in the code of a field join its run', () => {
      const [own, now] = ['REF Total', 'REF Sum'].map((code) => p(field(` ${code} `, r('9'))))
      expect(mergeParagraph(own!.replace('<w:r>', '<w:r w:rsidR="9">'), own!, now!)).toBe(
        now!.replace('<w:r>', '<w:r w:rsidR="9">'),
      )
    })
    it('a field put behind a simple one has runs of its own', () => {
      const own = r('Page ') + `<w:fldSimple w:instr=" PAGE ">${r('1')}</w:fldSimple>`
      const was = r('Page ') + field(' PAGE ', r('1'))
      expect(mergeParagraph(p(own), p(was), p(was + number))).toBe(p(own + number))
    })

    const beside: Record<string, string> = {
      ruby: '<w:ruby><w:rt><w:r><w:t>ka</w:t></w:r></w:rt><w:rubyBase><w:r><w:t>K</w:t></w:r></w:rubyBase></w:ruby>',
      picture: '<w:drawing><wp:inline/></w:drawing>',
      note: '<w:footnoteReference w:id="2"/>',
      field: '<w:fldChar w:fldCharType="end"/>',
    }
    for (const [name, xml] of Object.entries(beside))
      it(`text typed beside a ${name} stands apart from it`, () => {
        const [start, end] = [r('one', '<w:b/>'), r('two', '<w:b/>')]
        const own = `<w:r w:rsidR="9">${xml}</w:r>`
        const was = p(`${start}<w:r>${xml}</w:r>${end}`)
        for (const [left, right] of [
          [r('new'), ''],
          ['', r('new')],
        ])
          expect(
            mergeParagraph(
              p(start + own + end),
              was,
              p(`${start}${left}<w:r>${xml}</w:r>${right}${end}`),
            ),
          ).toBe(p(start + left + own + right + end))
      })

    it('a run parted by a field has its look on both sides, however it is spaced', () => {
      const run = (text: string) =>
        `<w:r>\n  <w:rPr><w:b/></w:rPr>\n  <w:t xml:space="preserve">${text}</w:t></w:r>`
      const was = p(r('onetwo', '<w:b/>'))
      const now = p(r('one', '<w:b/>') + number + r('two', '<w:b/>'))
      const out = mergeParagraph(p(run('onetwo')), was, now)!
      expect(out.replace(/\n\s*/g, '')).toBe(now)
    })
  })

  it('keeps proofing marks between distant edits to repeated text', () => {
    const words = 'again '.repeat(400)
    const marked = (start: string, end: string) =>
      p(
        r(start + words) +
          PROOF +
          r('again') +
          '<w:proofErr w:type="spellEnd"/>' +
          r(' ' + words + end),
      )
    const plain = (start: string, end: string) => p(r(start + words + 'again ' + words + end))
    expect(mergeParagraph(marked('A', 'Z'), plain('A', 'Z'), plain('Begin', 'End'))).toBe(
      marked('Begin', 'End'),
    )
  })

  it('marks between two edits of a long paragraph keep their places', () => {
    const words = Array.from({ length: 700 }, (_, i) => `word ${i} `).join('')
    const text = (start: string, end: string) => [r(start + words), r('middle'), r(words + end)]
    const [one, two, three] = text('Start ', 'end')
    const [left, , right] = text('Begin ', 'close')
    const out = mergeParagraph(
      p(one + a + two + z + three),
      p(r(`Start ${words}middle${words}end`)),
      p(r(`Begin ${words}middle${words}close`)),
    )
    expect(out).toBe(p(left + a + two + z + right))
  })

  it('text or a part of a field outside a run is never written', () => {
    const was = p(r('one'))
    const now = p(r('one') + '<w:fldChar w:fldCharType="begin"/>')
    expect(mergeParagraph(was, was, now)).toBeNull()
  })

  it('markup that is not whole ends the reading, never hangs it', () => {
    const was = p(r('one'))
    for (const own of [
      p('<w:r><w:t>one</w:t>'),
      p('</w:r><w:t>one</w:t>'),
      p(`<w:sdt><w:sdtPr/><w:sdtContent>${r('one')}`),
      p('<w:sdt><w:sdtPr><w:r><w:t>one</w:t></w:r></w:sdt>'),
    ])
      expect(mergeParagraph(own, was, p(r('two')))).toBeNull()
    expect(mergeParagraph(was, was, p('<w:r><w:t>two</w:t>'))).toBeNull()
    // what lacks a part it should have is an object of its own
    const odd = p(`<w:sdt><w:sdtPr/></w:sdt><w:fldSimple>${r('one')}</w:fldSimple>`)
    expect(mergeParagraph(odd, was, p(r('two')))).toContain('<w:sdt><w:sdtPr/></w:sdt>')
  })

  it('an original that is not the paragraph opened is not merged', () => {
    expect(mergeParagraph(p(r('one two')), p(r('one')), p(r('one!')))).toBeNull()
    expect(mergeParagraph(p(r('one')), p(r('one two')), p(r('one two!')))).toBeNull()
  })
})
