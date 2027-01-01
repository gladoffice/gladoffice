// SPDX-License-Identifier: Apache-2.0
// Track Changes over paragraph splits and joins in an opened file (docs-word-fidelity.md, 10,
// Splits and joins while tracking): real docxIndex values, saved, reopened and settled.
import {
  acceptAllRevisions,
  applyRevisionsBy,
  collectRevisions,
  rejectAllRevisions,
} from '@gladoffice/docs-core/editor/revisions'
import {
  acceptCurrentRevision,
  rejectCurrentRevision,
} from '@gladoffice/docs-core/editor/settle-current'
import { bookmarkRanges } from '@gladoffice/docs-core/editor/bookmarks'
import { clearFormatting } from '@gladoffice/docs-core/editor/caret-marks'
import { keepsChanges } from '@gladoffice/docs-core/editor/unsettled-changes'
import type { Editor } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import { Plugin } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { describe, expect, it } from 'vitest'
import { after, editAndSave, run, saved } from './helpers/checked-save'

const p = (text: string, pPr = '') => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}${run(text)}</w:p>`
const BODY = p('Alpha one.') + p('Beta two.', '<w:jc w:val="center"/>') + p('Tail')
const BEFORE = ['Alpha one.', 'Beta two.', 'Tail']

const track = (editor: Editor) => {
  editor.storage.trackChanges.enabled = true
  editor.storage.trackChanges.author = 'Me'
}
const caret = (editor: Editor, text: string, offset?: number) =>
  editor.commands.setTextSelection(after(editor, text, offset))
const select = (editor: Editor, from: string, to: string) =>
  editor.commands.setTextSelection({ from: after(editor, from, 0), to: after(editor, to) })
const press = (editor: Editor, key: string) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  return !!editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event))
}
const lines = (editor: Editor) => {
  const out: string[] = []
  editor.state.doc.forEach((node) => out.push(node.textContent))
  return out
}

/** `edit` recorded in `body`, saved and reopened; all accepted, then all rejected, both live
 * and in the reopened file */
async function outcomes(body: Parameters<typeof editAndSave>[0], edit: (editor: Editor) => void) {
  const recorded = (editor: Editor) => {
    track(editor)
    edit(editor)
  }
  const written = saved(await editAndSave(body, recorded))
  const settled = async (settle: (editor: Editor) => void) => {
    let live: string[] = []
    await editAndSave(body, (editor) => {
      recorded(editor)
      settle(editor)
      expect(collectRevisions(editor.state.doc)).toEqual([])
      live = lines(editor)
    })
    const again = saved(
      await editAndSave(written.xml.slice('<w:body>'.length), (editor) => {
        settle(editor)
        expect(lines(editor)).toEqual(live)
      }),
    )
    expect(again.xml).not.toMatch(/<w:(?:ins|del)\b/)
    return { lines: live, xml: again.xml }
  }
  return {
    xml: written.xml,
    accepted: await settled(acceptAllRevisions),
    rejected: await settled(rejectAllRevisions),
  }
}

describe("a paragraph with another author's pending format", () => {
  const first = '<w:jc w:val="right"/>'
  const change = `<w:pPrChange w:id="4" w:author="Bob" w:date="2026-12-01T00:00:00Z"><w:pPr>${first}</w:pPr></w:pPrChange>`
  const FORMATS = {
    heading: '<w:pStyle w:val="Heading1"/>',
    alignment: '<w:jc w:val="center"/>',
    list: '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>',
  }
  const EDITS: Record<string, (editor: Editor) => void> = {
    'a join with the one before': (editor) => {
      editor.commands.setTextSelection({
        from: after(editor, 'Before'),
        to: after(editor, 'Bobs', 0),
      })
      editor.commands.deleteSelection()
    },
    'a paste of paragraphs': (editor) => {
      caret(editor, 'Bobs', 2)
      paste(editor, 'P', 'Q')
    },
  }
  const paragraphs = (editor: Editor) =>
    editor.state.doc.children.map(({ type, attrs, textContent }) => [
      type.name,
      attrs.align,
      attrs.pPrChange,
      textContent,
    ])
  for (const [name, pPr] of Object.entries(FORMATS)) {
    const body = p('Before') + p('Bobs', pPr + change) + p('Tail')
    for (const [what, edit] of Object.entries(EDITS))
      it(`keeps Bob's ${name} and his record of it through ${what}`, async () => {
        const { xml } = saved(
          await editAndSave(body, (editor) => {
            const before = paragraphs(editor)
            track(editor)
            edit(editor)
            applyRevisionsBy(editor, 'Me', 'reject')
            expect(paragraphs(editor)).toEqual(before)
            edit(editor)
          }),
        )
        expect(xml.match(/<w:pPrChange [^>]*>.*?<\/w:pPrChange>/g)).toEqual([change])
        expect(xml).toContain(pPr)
      })

    it(`with Bob's ${name}, given another format, has one record: the last author's, of the first properties`, async () => {
      const { xml } = saved(
        await editAndSave(body, (editor) => {
          track(editor)
          caret(editor, 'Bobs', 2)
          const type = editor.state.selection.$from.parent.type.name
          editor.commands.updateAttributes(type, { align: 'both' })
        }),
      )
      const records = xml.match(/<w:pPrChange [^>]*>.*?<\/w:pPrChange>/g)
      expect(records).toHaveLength(1)
      expect(records![0]).toContain('w:author="Me"')
      expect(records![0]).toContain(`<w:pPr>${first}</w:pPr>`)
      await editAndSave(xml.slice('<w:body>'.length), (editor) => {
        rejectAllRevisions(editor)
        expect(paragraphs(editor)[1]).toEqual(['docParagraph', 'right', null, 'Bobs'])
      })
    })

    it(`gives Bob's ${name} and his record back when only the later format is rejected`, async () => {
      const { xml } = saved(
        await editAndSave(body, (editor) => {
          const before = paragraphs(editor)
          track(editor)
          for (const align of ['both', 'left']) {
            caret(editor, 'Bobs', 2)
            const type = editor.state.selection.$from.parent.type.name
            editor.commands.updateAttributes(type, { align })
          }
          applyRevisionsBy(editor, 'Me', 'reject')
          expect(paragraphs(editor)).toEqual(before)
        }),
      )
      expect(xml.match(/<w:pPrChange [^>]*>.*?<\/w:pPrChange>/g)).toEqual([change])
      expect(xml).toContain(pPr)
    })
  }
})

it('a paste before a bookmarked paragraph, typed over: Reject All leaves the bookmark in it', async () => {
  const body = `${p('Head')}<w:p><w:bookmarkStart w:id="1" w:name="here"/>${run('Marked')}<w:bookmarkEnd w:id="1"/></w:p>${p('Tail')}`
  await editAndSave(body, (editor) => {
    track(editor)
    caret(editor, 'Marked', 0)
    paste(editor, 'One', 'Two')
    select(editor, 'Head', 'On')
    editor.commands.insertContent('X')
    rejectAllRevisions(editor)
    expect(lines(editor)).toEqual(['Head', 'Marked', 'Tail'])
    const { from, to } = bookmarkRanges(editor.state.doc).get('here')!
    expect(editor.state.doc.textBetween(from, to)).toBe('Marked')
  })
})

describe("one author's format over another's", () => {
  const FLAGS = ['bold', 'italic', 'strike'] as const
  const change = (tag: string) =>
    `<w:${tag}Change w:id="4" w:author="Bob" w:date="2026-12-01T00:00:00Z"><w:${tag}/></w:${tag}Change>`
  const bold = run('One').replace('<w:r>', `<w:r><w:rPr><w:b/>${change('rPr')}</w:rPr>`)
  const FILE = `<w:p><w:pPr><w:jc w:val="right"/>${change('pPr')}</w:pPr>${bold}</w:p>${p('Two')}`
  /** the format of each character and paragraph */
  const look = (editor: Editor) => {
    const out: Record<string, unknown> = {}
    editor.state.doc.descendants((node, pos) => {
      if (node.isTextblock) out[`${pos} align`] = node.attrs.align ?? null
      for (let i = 0; node.isText && i < node.text!.length; i++)
        for (const flag of FLAGS)
          out[`${pos + i} ${flag}`] = node.marks.some(({ type }) => type.name === flag)
    })
    return out
  }
  const as = (editor: Editor, author: string) => {
    track(editor)
    editor.storage.trackChanges.author = author
  }
  /** random formats, one after the other */
  const format = (editor: Editor, seed: number, author: string) => {
    let state = seed
    const random = (n: number) => {
      state = (state * 1103515245 + 12345) % 2147483648
      return Math.floor((state / 2147483648) * n)
    }
    as(editor, author)
    for (let i = 0; i < 3; i++) {
      const from = after(editor, random(2) ? 'One' : 'Two', 0)
      editor.commands.setTextSelection({ from: from + random(3), to: from + 3 })
      const flag = FLAGS[random(4)]
      if (flag) editor.commands.toggleMark(flag)
      else
        editor.commands.updateAttributes('docParagraph', {
          align: ['center', 'both', null][random(3)],
        })
    }
  }

  for (const [name, body] of Object.entries({ 'just made': p('One'), "the file's": FILE }))
    it(`accepted leaves the other pending, live and saved: ${name}`, async () => {
      const mine = (editor: Editor) => {
        const selectAll = () => select(editor, 'One', 'One')
        if (body !== FILE) {
          as(editor, 'Bob')
          selectAll()
          editor.commands.toggleMark('bold')
          editor.commands.updateAttributes('docParagraph', { align: 'right' })
        }
        as(editor, 'Me')
        selectAll()
        editor.commands.toggleMark('italic')
        editor.commands.updateAttributes('docParagraph', { keepNext: true })
        applyRevisionsBy(editor, 'Me', 'accept')
        const left = collectRevisions(editor.state.doc)
        expect(left.map(({ author, kind }) => [author, kind])).toEqual([
          ['Bob', 'pPrChange'],
          ['Bob', 'rPrChange'],
        ])
      }
      const settled = (editor: Editor) => {
        applyRevisionsBy(editor, 'Bob', 'reject')
        expect(collectRevisions(editor.state.doc)).toEqual([])
        expect(look(editor)).toMatchObject({ '0 align': null, '1 bold': false, '1 italic': true })
        expect(editor.state.doc.firstChild!.attrs.keepNext).toBe(true)
      }
      const pending = saved(await editAndSave(body, mine)).xml
      const reopened = await editAndSave(pending.slice('<w:body>'.length), settled)
      const live = await editAndSave(body, (editor) => {
        mine(editor)
        settled(editor)
      })
      for (const { xml } of [saved(live), saved(reopened)]) {
        expect(xml).toMatch(/<w:keepNext\/>.*<w:i\/>/)
        expect(xml).not.toMatch(/<w:b\/>|<w:jc |Change/)
      }
    })

  it("an accepted font goes into the other's old properties as it is on the text", async () => {
    const cs = '<w:rFonts w:cs="Arial"/>'
    const xml = saved(
      await editAndSave(FILE.replace('<w:rPr/>', `<w:rPr>${cs}</w:rPr>`), (editor) => {
        as(editor, 'Me')
        select(editor, 'One', 'One')
        editor.commands.setMark('docTextStyle', { font: 'Georgia', fontAscii: 'Georgia' })
        applyRevisionsBy(editor, 'Me', 'accept')
      }),
    ).xml
    expect(xml.match(/<w:rFonts[^>]*>/g)).toHaveLength(2)
    expect(xml).not.toContain('w:eastAsia')
  })

  it('random formats of two: settling the one settles nothing of the other', async () => {
    for (let seed = 1; seed <= 40; seed++)
      for (const body of [FILE, p('One') + p('Two')])
        await editAndSave(body, (editor) => {
          const authors = () => collectRevisions(editor.state.doc).map(({ author }) => author)
          format(editor, seed, 'Bob')
          const [bobs, bobsChanges] = [look(editor), authors()]
          format(editor, seed + 500, 'Me')
          const mine = look(editor)
          const both = editor.state
          rejectAllRevisions(editor)
          const original = look(editor)
          editor.view.updateState(both)

          applyRevisionsBy(editor, 'Me', 'reject')
          expect(look(editor), `#${seed}: mine rejected`).toEqual(bobs)
          expect(authors()).toEqual(bobsChanges)
          editor.view.updateState(both)

          applyRevisionsBy(editor, 'Me', 'accept')
          expect(look(editor), `#${seed}: mine accepted`).toEqual(mine)
          applyRevisionsBy(editor, 'Bob', 'reject')
          expect(authors(), `#${seed}`).toEqual([])
          const want = Object.keys(mine).map((key) => [
            key,
            mine[key] === bobs[key] ? original[key] : mine[key],
          ])
          expect(look(editor), `#${seed}: then Bob's rejected`).toEqual(Object.fromEntries(want))
        })
  })
})

describe('formatted text', () => {
  it("another author's later format takes the record, and rejected gives the first one's back", async () => {
    const old = '<w:rPr><w:lang w:val="fr-FR"/></w:rPr>'
    const change = `<w:rPrChange ${by(4)}>${old}</w:rPrChange>`
    const body = `<w:p>${styled('Bobs', `<w:b/><w:lang w:val="fr-FR"/>${change}`)}</w:p>`
    const records = (xml: string) => xml.match(/<w:rPrChange .*?<\/w:rPrChange>/g)
    const italic = (editor: Editor) => {
      track(editor)
      select(editor, 'Bobs', 'Bobs')
      editor.commands.toggleMark('italic')
    }
    const mine = saved(await editAndSave(body, italic)).xml
    expect(records(mine)).toHaveLength(1)
    expect(records(mine)![0]).toContain('w:author="Me"')
    expect(records(mine)![0]).toContain(old)
    const rejected = saved(
      await editAndSave(body, (editor) => {
        const before = editor.getJSON()
        italic(editor)
        applyRevisionsBy(editor, 'Me', 'reject')
        expect(editor.getJSON()).toEqual(before)
      }),
    )
    expect(records(rejected.xml)).toEqual([change])
    const all = await editAndSave(body, (editor) => {
      italic(editor)
      rejectAllRevisions(editor)
      expect(changes(editor)).toEqual([])
    })
    expect(saved(all).xml).not.toMatch(/<w:(?:b|i|rPrChange)[ /]/)
  })

  const by = (id: number) => `w:id="${id}" w:author="Bob" w:date="2026-12-01T00:00:00Z"`
  const styled = (text: string, rPr = '<w:b/>') =>
    run(text).replace('<w:r>', `<w:r><w:rPr>${rPr}</w:rPr>`)
  const struck = (xml: string) =>
    `<w:del ${by(1)}>${xml.replace(/w:t(?=[ >])/g, 'w:delText')}</w:del>`
  const changes = (editor: Editor) => {
    const { doc } = editor.state
    return collectRevisions(doc).map(
      (r) => `${r.kind} ${r.author} ${doc.textBetween(r.from, r.to)}`,
    )
  }
  const marked = `<w:p><w:pPr><w:rPr><w:ins ${by(3)}/></w:rPr></w:pPr><w:ins ${by(4)}>${run('new')}</w:ins></w:p>`
  const centred = `<w:p><w:pPr><w:jc w:val="center"/><w:pPrChange ${by(5)}><w:pPr/></w:pPrChange></w:pPr>${run('Two')}</w:p>`

  for (const [name, title, settle, left] of [
    ['Accept All', struck(styled('Title')), acceptAllRevisions, ['', 'new', 'Two']],
    ['Reject All', `<w:ins ${by(1)}>${styled('Title')}</w:ins>`, rejectAllRevisions, ['', 'Two']],
  ] as const)
    it(`that ${name} takes out of a selected paragraph leaves no change behind`, async () => {
      const { xml } = saved(
        await editAndSave(`<w:p>${title}</w:p>${marked}${centred}`, (editor) => {
          track(editor)
          select(editor, 'Title', 'Title')
          // whatever a plugin appends to it is part of it
          const appendTransaction: Plugin['spec']['appendTransaction'] = (trs, _old, { tr }) =>
            trs.some((t) => t.getMeta('trackIgnore'))
              ? tr.setNodeAttribute(0, 'keepNext', true)
              : null
          editor.registerPlugin(new Plugin({ appendTransaction }))
          settle(editor)
          expect(lines(editor)).toEqual(left)
          expect(changes(editor)).toEqual([])
        }),
      )
      expect(xml).not.toMatch(/<w:(?:ins|del|pPrChange)\b/)
    })

  it('selected when Undo goes back to an empty paragraph leaves no change behind', async () => {
    await editAndSave(`<w:p>${styled('One')}</w:p><w:p/>${marked}`, (editor) => {
      track(editor)
      const before = changes(editor)
      editor.commands.setTextSelection(6)
      press(editor, 'Enter')
      select(editor, 'One', 'One')
      editor.view.dispatch(editor.state.tr.insertText('x'))
      expect(changes(editor)).not.toEqual(before)
      while (editor.commands.undo());
      expect(changes(editor)).toEqual(before)
    })
  })

  it('is listed apart from its insertion or deletion, and settled with it or alone', async () => {
    const body = p('One two three') + `<w:p><w:ins ${by(1)}>${run('Bob wrote')}</w:ins></w:p>`
    const edited = (editor: Editor) => {
      track(editor)
      select(editor, 'two', 'two')
      editor.commands.toggleMark('bold')
      editor.commands.deleteSelection()
      select(editor, 'wrote', 'wrote')
      editor.commands.toggleMark('bold')
      expect(changes(editor)).toEqual([
        'del Me two',
        'rPrChange Me two',
        'ins Bob Bob wrote',
        'rPrChange Me wrote',
      ])
    }
    const { accepted, rejected } = await outcomes(body, edited)
    expect([accepted.lines, rejected.lines]).toEqual([
      ['One  three', 'Bob wrote'],
      ['One two three', ''],
    ])
    expect(accepted.xml).toMatch(/<w:b\/>.*wrote/)
    expect(rejected.xml).not.toContain('<w:b/>')
    await editAndSave(body, (editor) => {
      edited(editor)
      caret(editor, 'two', 1)
      rejectCurrentRevision(editor)
      expect(changes(editor)[0]).toBe('rPrChange Me two')
      acceptCurrentRevision(editor)
      expect(changes(editor)).toEqual(['ins Bob Bob wrote', 'rPrChange Me wrote'])
    })
  })

  it('with a line break, and with a Chinese font, goes back whole', async () => {
    const font = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="SimSun"/>'
    const record = `<w:rPrChange ${by(2)}><w:rPr>${font}</w:rPr></w:rPrChange>`
    const broken = styled('two', font).replace('</w:t>', '</w:t><w:br/>')
    const body = (rPr: string) => `<w:p>${broken}</w:p><w:p>${styled('Three', rPr)}</w:p>`
    let want: unknown
    await editAndSave(body(font), (editor) => {
      want = editor.getJSON().content
    })
    await editAndSave(body(font.replace('SimSun', 'KaiTi') + record), (editor) => {
      track(editor)
      const range = { from: 1, to: 5 }
      editor.commands.setTextSelection(range)
      editor.commands.toggleMark('bold')
      const kaiti = { font: 'KaiTi', eastAsiaFont: 'KaiTi', eaSlotEmpty: false }
      editor.commands.updateAttributes('docTextStyle', kaiti)
      expect(collectRevisions(editor.state.doc)[0]).toMatchObject({ ...range, kind: 'rPrChange' })
      rejectAllRevisions(editor)
      expect(editor.getJSON().content).toEqual(want)
    })
  })

  // as a file may have it, with values the editor has no field for
  const LOOK =
    '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Tahoma"/><w:b w:val="0"/><w:caps/>' +
    '<w:dstrike/><w:color w:val="FF0000" w:themeColor="accent2"/><w:spacing w:val="20"/>' +
    '<w:w w:val="150"/><w:kern w:val="28"/><w:position w:val="6"/><w:sz w:val="30"/>' +
    '<w:szCs w:val="26"/><w:u w:val="double"/><w:shd w:val="pct10" w:color="auto" w:fill="FFFF00"/>' +
    '<w:lang w:val="fr-FR" w:eastAsia="ja-JP"/>'
  const plain = `<w:p>${styled('text', LOOK)}</w:p>`
  const rPrOf = (xml: string) => xml.match(/<w:r><w:rPr>(.*)<\/w:rPr><w:t/)?.[1]
  const NEW: Record<string, (editor: Editor) => unknown> = {
    'caps, scale, kerning, position and shading': (editor) =>
      editor.commands.updateAttributes('docTextStyle', {
        caps: 'small',
        dstrike: null,
        charScalePct: 80,
        kernHalfPoints: null,
        positionHalfPoints: -4,
        shading: '00FF00',
      }),
    'caps alone': (editor) => editor.commands.updateAttributes('docTextStyle', { caps: null }),
    'Clear Formatting': (editor) => clearFormatting(editor),
  }
  for (const [name, change] of Object.entries(NEW)) {
    it(`a rejected change gives the old run properties as the file had them: ${name}`, async () => {
      const edit = (editor: Editor) => {
        track(editor)
        select(editor, 'text', 'text')
        change(editor)
        expect(changes(editor)).toEqual(['rPrChange Me text'])
      }
      const pending = saved(await editAndSave(plain, edit)).xml
      expect(pending).toMatch(/<w:rPrChange [^>]*><w:rPr>(.*?)<\/w:rPr><\/w:rPrChange>/)
      expect(/<w:rPrChange [^>]*><w:rPr>(.*?)<\/w:rPr>/.exec(pending)![1]).toBe(LOOK)
      const live = await editAndSave(plain, (editor) => {
        const before = editor.getJSON()
        edit(editor)
        rejectAllRevisions(editor)
        expect(editor.getJSON()).toEqual(before)
      })
      const reopened = await editAndSave(pending.slice('<w:body>'.length), rejectAllRevisions)
      for (const { xml } of [saved(live), saved(reopened)]) expect(rPrOf(xml)).toBe(LOOK)
    })

    it(`over another author's change, each is taken back alone: ${name}`, async () => {
      const bobs = `<w:i/>${LOOK}<w:rPrChange ${by(7)}><w:rPr>${LOOK}</w:rPr></w:rPrChange>`
      const { xml } = saved(
        await editAndSave(`<w:p>${styled('text', bobs)}</w:p>`, (editor) => {
          const before = editor.getJSON()
          track(editor)
          select(editor, 'text', 'text')
          change(editor)
          applyRevisionsBy(editor, 'Me', 'reject')
          expect(editor.getJSON()).toEqual(before)
          change(editor)
          rejectAllRevisions(editor)
        }),
      )
      expect(rPrOf(xml)).toBe(LOOK)
    })
  }

  it('text typed into it is no part of it, and Accept All leaves nothing behind', async () => {
    const pending = `<w:b/><w:rPrChange ${by(7)}><w:rPr/></w:rPrChange>`
    await editAndSave(`<w:p>${styled('text', pending)}</w:p>`, (editor, parsed) => {
      track(editor)
      caret(editor, 'text', 2)
      editor.view.dispatch(editor.state.tr.insertText('new'))
      acceptAllRevisions(editor)
      expect(keepsChanges(editor.state.doc, parsed.blocks)).toBe(false)
    })
  })

  it('beside text with the same format and no change, only the changed words hold it', async () => {
    const { xml } = saved(
      await editAndSave(`<w:p>${styled('One')}${run('Two')}</w:p>`, (editor) => {
        track(editor)
        select(editor, 'One', 'One')
        clearFormatting(editor)
      }),
    )
    expect(xml).toMatch(/<w:rPrChange .*One<.*<w:r><w:t[^>]*>Two</)
  })

  it('takes back every property when its new format is rejected', async () => {
    const own =
      '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:szCs w:val="30"/><w:lang w:val="fr-FR"/>'
    const reformatted = `<w:b/><w:lang w:val="de-DE"/><w:rPrChange ${by(2)}><w:rPr>${own}</w:rPr></w:rPrChange>`
    const { xml } = saved(
      await editAndSave(
        `<w:p>${styled('One two', own)}</w:p><w:p>${styled('Three', reformatted)}</w:p>`,
        (editor) => {
          track(editor)
          select(editor, 'two', 'two')
          editor.commands.toggleMark('bold')
          rejectAllRevisions(editor)
        },
      ),
    )
    const formats = xml.match(/<w:rPr>.*?<\/w:rPr>/g)!
    expect([...new Set(formats)]).toEqual([`<w:rPr>${own}</w:rPr>`])
  })
})

describe("a deletion of another author's pending block", () => {
  const cell = (text: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="900" w:type="dxa"/></w:tcPr>${p(text)}</w:tc>`
  const bob = 'w:author="Bob" w:date="2026-12-01T00:00:00Z"'
  const table = (mark: string) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="900"/><w:gridCol w:w="900"/></w:tblGrid><w:tr>${mark && `<w:trPr>${mark}</w:trPr>`}${cell('c1')}${cell('c2')}</w:tr></w:tbl>`
  const INSERTED = table(`<w:ins w:id="70" ${bob}/>`)
  const PARAGRAPH = `<w:p><w:pPr><w:rPr><w:ins w:id="70" ${bob}/></w:rPr></w:pPr><w:ins w:id="71" ${bob}>${run('Bob wrote')}</w:ins></w:p>`
  const deleteSecond = (editor: Editor) => {
    track(editor)
    const { doc } = editor.state
    editor.view.dispatch(
      editor.state.tr.delete(doc.child(0).nodeSize, doc.child(0).nodeSize + doc.child(1).nodeSize),
    )
  }
  const changes = (editor: Editor) =>
    collectRevisions(editor.state.doc).map((r) => `${r.kind} ${r.author}`)

  for (const [name, block, struck, pending] of [
    ['table', INSERTED, 'blockDel Me', 'blockIns Bob'],
    ['paragraph', PARAGRAPH, 'both Me', 'ins Bob'],
  ] as const)
    it(`marks the ${name}, and rejecting it leaves the insertion pending`, async () => {
      const body = p('First') + block + p('Tail', '<w:jc w:val="center"/>')
      const { xml } = saved(
        await editAndSave(body, (editor) => {
          deleteSecond(editor)
          expect(changes(editor)).toEqual([struck])
        }),
      )
      expect(xml).toMatch(/<w:ins [^>]*w:author="Bob"/)
      expect(xml).toMatch(/<w:del [^>]*w:author="Me"/)
      const back = saved(
        await editAndSave(body, (editor) => {
          deleteSecond(editor)
          editor.commands.setTextSelection(after(editor, 'First') + 3)
          rejectCurrentRevision(editor)
          expect(changes(editor)).toEqual([pending])
        }),
      )
      expect(back.xml).toMatch(/<w:ins [^>]*w:author="Bob"/)
      expect(back.xml).not.toContain('<w:del')
      await editAndSave(body, (editor) => {
        deleteSecond(editor)
        rejectAllRevisions(editor)
        expect(lines(editor)).toEqual(['First', 'Tail'])
      })
    })

  it('a reopened table inserted by one author and deleted by another settles as in the session', async () => {
    const marks = `<w:ins w:id="70" ${bob}/><w:del w:id="71" w:author="Me"/>`
    const row = /<w:tr>.*<\/w:tr>/.exec(table(marks))![0]
    const body = p('First') + table(marks).replace(row, () => row + row) + p('Tail')
    const all = saved(
      await editAndSave(body, (editor) => {
        expect(changes(editor)).toEqual(['blockDel Me'])
        rejectAllRevisions(editor)
        expect(lines(editor)).toEqual(['First', 'Tail'])
      }),
    )
    expect(all.xml).not.toContain('<w:tbl>')
    const one = saved(
      await editAndSave(body, (editor) => {
        editor.commands.setTextSelection(after(editor, 'First'))
        rejectCurrentRevision(editor)
        expect(changes(editor)).toEqual(['blockIns Bob'])
      }),
    )
    expect(one.xml).toMatch(/<w:trPr><w:ins [^>]*w:author="Bob"/)
    expect(one.xml).not.toContain('<w:del')
  })

  it('a deleted table marks no paragraph after it as reformatted', async () => {
    await editAndSave(
      p('First') + table('') + p('Tail', '<w:jc w:val="center"/>') + p('End'),
      (editor) => {
        deleteSecond(editor)
        expect(changes(editor)).toEqual(['blockDel Me'])
      },
    )
  })
})

const LIST = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'
const paste = (editor: Editor, ...texts: string[]) => {
  const { schema } = editor
  const pasted = texts.map((text) => schema.nodes.docParagraph!.create(null, schema.text(text)))
  editor.view.dispatch(editor.state.tr.replaceSelection(new Slice(Fragment.from(pasted), 1, 1)))
}

describe('Enter while tracking', () => {
  it('over the first or the last words of a paragraph, or all of it, keeps them on Reject All', async () => {
    for (const words of ['Beta', 'two.', 'Beta two.']) {
      const { accepted, rejected } = await outcomes(BODY, (editor) => {
        select(editor, words, words)
        press(editor, 'Enter')
      })
      expect(accepted.lines.join(''), words).toBe(BEFORE.join('').replace(words, ''))
      expect(rejected.lines.join(''), words).toBe(BEFORE.join(''))
    }
  })

  it('and formatting the new paragraph leaves the next one alone on Reject All', async () => {
    const { rejected } = await outcomes(BODY, (editor) => {
      caret(editor, 'Alpha one.')
      press(editor, 'Enter')
      editor.commands.insertContent('new')
      editor.commands.updateAttributes('docParagraph', { align: 'right' })
    })
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('twice, to leave a list, takes no item with it on Reject All', async () => {
    const { rejected } = await outcomes(p('Item one', LIST) + p('Item two', LIST), (editor) => {
      caret(editor, 'Item one')
      press(editor, 'Enter')
      press(editor, 'Enter')
    })
    expect(rejected.lines).toEqual(['Item one', 'Item two'])
  })

  it('over the start of a list item into the next repeats no item', async () => {
    const body = p('Item one', LIST) + p('Item two', LIST) + p('Tail')
    const { rejected } = await outcomes(body, (editor) => {
      select(editor, 'Item one', 'Item t')
      press(editor, 'Enter')
    })
    expect(rejected.lines).toEqual(['Item one', 'Item two', 'Tail'])
  })

  it('at the end of a paragraph, then typing, keeps the paragraph once', async () => {
    const { xml, accepted, rejected } = await outcomes(BODY, (editor) => {
      caret(editor, 'Beta two.')
      press(editor, 'Enter')
      editor.commands.insertContent('new')
    })
    expect(xml).not.toContain('<w:del')
    expect(accepted.lines).toEqual(['Alpha one.', 'Beta two.', 'new', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('at the start of a paragraph inserts an empty one, and the paragraph keeps its properties', async () => {
    const { accepted, rejected } = await outcomes(BODY, (editor) => {
      caret(editor, 'Beta', 0)
      press(editor, 'Enter')
    })
    expect(accepted.lines).toEqual(['Alpha one.', '', 'Beta two.', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
    expect(rejected.xml).toContain('<w:jc w:val="center"/>')
  })

  it('inside a paragraph records the new mark', async () => {
    const { xml, accepted, rejected } = await outcomes(BODY, (editor) => {
      caret(editor, 'Beta')
      press(editor, 'Enter')
    })
    expect(xml.match(/<w:(?:ins|del)\b/g)).toEqual(['<w:ins'])
    expect(accepted.lines).toEqual(['Alpha one.', 'Beta', ' two.', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('inside, at the start and at the end of a list item leaves the item on Reject All', async () => {
    const item = (text: string) =>
      p(text, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')
    const body = item('Item one') + item('Item two') + p('Tail')
    for (const offset of [0, 4, 8]) {
      const { rejected, xml } = await outcomes(body, (editor) => {
        caret(editor, 'Item one', offset)
        press(editor, 'Enter')
      })
      expect(xml).not.toContain('<w:del')
      expect(rejected.lines, String(offset)).toEqual(['Item one', 'Item two', 'Tail'])
    }
  })

  it('then Backspace joins the paragraph again, with no change left', async () => {
    for (const offset of [0, 4, 9]) {
      const out = saved(
        await editAndSave(BODY, (editor) => {
          track(editor)
          caret(editor, 'Beta two.', offset)
          press(editor, 'Enter')
          press(editor, 'Backspace')
          expect(collectRevisions(editor.state.doc)).toEqual([])
          expect(lines(editor)).toEqual(BEFORE)
        }),
      )
      expect(out.xml).toContain('<w:jc w:val="center"/>')
    }
  })

  it('and Backspace after typing keeps the typed text an insertion', async () => {
    const { rejected, accepted } = await outcomes(BODY, (editor) => {
      caret(editor, 'Beta two.')
      press(editor, 'Enter')
      editor.commands.insertContent('new')
      caret(editor, 'new', 0)
      press(editor, 'Backspace')
    })
    expect(accepted.lines).toEqual(['Alpha one.', 'Beta two.new', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
  })
})

describe('a deletion over paragraphs while tracking', () => {
  it('of whole paragraphs keeps their order', async () => {
    const { rejected } = await outcomes(BODY, (editor) => {
      editor.view.dispatch(editor.state.tr.delete(0, after(editor, 'Beta two.') + 1))
    })
    expect(rejected.lines).toEqual(BEFORE)
    const all = await outcomes(BODY, (editor) => {
      editor.commands.selectAll()
      press(editor, 'Backspace')
    })
    expect(all.rejected.lines.filter(Boolean)).toEqual(BEFORE)
  })

  it('replaced by two pasted paragraphs keeps the struck text on Reject All', async () => {
    const { accepted, rejected } = await outcomes(BODY, (editor) => {
      select(editor, 'two.', 'two.')
      paste(editor, 'P1', 'P2')
    })
    expect(accepted.lines).toEqual(['Alpha one.', 'Beta P1', 'P2', 'Tail'])
    expect(rejected.lines.join('')).toBe(BEFORE.join(''))
  })

  it('into a table cell, out of one or between two is refused', async () => {
    const cell = (text: string) =>
      `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${p(text)}</w:tc>`
    const body =
      p('Before') +
      `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${cell('one')}${cell('two')}</w:tr></w:tbl>` +
      p('Tail')
    for (const [from, to] of [
      ['fore', 'on'],
      ['wo', 'Ta'],
      ['ne', 'tw'],
    ] as const)
      await editAndSave(body, (editor) => {
        track(editor)
        const { doc } = editor.state
        editor.view.dispatch(editor.state.tr.delete(after(editor, from, 0), after(editor, to)))
        expect(editor.state.doc.eq(doc), from).toBe(true)
      })
  })

  it('Backspace at the start of a paragraph strikes the mark before it', async () => {
    const { xml, accepted, rejected } = await outcomes(BODY, (editor) => {
      caret(editor, 'Beta', 0)
      press(editor, 'Backspace')
      expect(editor.state.selection.from).toBe(after(editor, 'Alpha one.'))
    })
    expect(xml).toMatch(/<w:rPr><w:del [^>]*\/><\/w:rPr>/)
    expect(accepted.lines).toEqual(['Alpha one.Beta two.', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
    expect(rejected.xml).toContain('<w:jc w:val="center"/>')
  })

  it('strikes the text and the mark between, and the paragraphs stay on show', async () => {
    const { xml, accepted, rejected } = await outcomes(BODY, (editor) => {
      select(editor, 'one', 'Beta')
      press(editor, 'Backspace')
      expect(lines(editor)).toEqual(BEFORE)
    })
    expect(xml.match(/<w:delText/g)).toHaveLength(2)
    expect(accepted.lines).toEqual(['Alpha  two.', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
    expect(rejected.xml.match(/<w:jc w:val="center"\/>/g)).toHaveLength(1)
  })

  it('records a paragraph between two others as deleted', async () => {
    const { accepted, rejected } = await outcomes(BODY, (editor) => {
      select(editor, 'one', 'Ta')
      press(editor, 'Backspace')
      expect(lines(editor)).toEqual(BEFORE)
    })
    expect(accepted.lines).toEqual(['Alpha il'])
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('from the start of a paragraph into the next keeps the struck text', async () => {
    const { accepted, rejected } = await outcomes(BODY, (editor) => {
      select(editor, 'Alpha', 'Beta')
      editor.commands.deleteSelection()
      expect(lines(editor)).toEqual(BEFORE)
    })
    expect(accepted.lines).toEqual([' two.', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('replaced by typed text keeps both beside the new text', async () => {
    const { accepted, rejected } = await outcomes(BODY, (editor) => {
      editor.commands.insertContentAt(
        { from: after(editor, 'one', 0), to: after(editor, 'Beta') },
        'new',
      )
    })
    expect(accepted.lines).toEqual(['Alpha new two.', 'Tail'])
    expect(rejected.lines).toEqual(BEFORE)
  })

  it('in a table cell strikes the text and keeps the paragraphs', async () => {
    const body =
      '<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>' +
      `<w:tr><w:tc><w:tcPr><w:tcW w:w="4000" w:type="dxa"/></w:tcPr>${p('Cell one')}${p('Cell two')}</w:tc></w:tr></w:tbl>${p('Tail')}`
    const { rejected } = await outcomes(body, (editor) => {
      editor.commands.setTextSelection({
        from: after(editor, 'Cell one', 5),
        to: after(editor, 'Cell two', 4),
      })
      press(editor, 'Backspace')
    })
    expect(rejected.lines).toEqual(['Cell oneCell two', 'Tail'])
  })

  it('of the text of several selected cells is recorded in each', async () => {
    const cell = (content: string) =>
      `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${content}</w:tc>`
    const body = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${cell(p('one') + p('more'))}${cell(p('two'))}${cell(p('three'))}</w:tr></w:tbl>${p('Tail')}`
    const { xml, accepted, rejected } = await outcomes(body, (editor) => {
      const at = (text: string) => {
        const $pos = editor.state.doc.resolve(after(editor, text))
        return $pos.before($pos.depth - 1)
      }
      const cells = CellSelection.create(editor.state.doc, at('one'), at('two'))
      editor.view.dispatch(editor.state.tr.setSelection(cells))
      press(editor, 'Delete')
      expect(lines(editor)).toEqual(['onemoretwothree', 'Tail'])
    })
    expect(xml.match(/<w:delText[^>]*>[^<]*/g)?.map((s) => s.replace(/.*>/, ''))).toEqual([
      'one',
      'more',
      'two',
    ])
    expect(accepted.lines).toEqual(['three', 'Tail'])
    expect(rejected.lines).toEqual(['onemoretwothree', 'Tail'])
  })

  it('is undone in one step', async () => {
    await editAndSave(BODY, (editor) => {
      track(editor)
      select(editor, 'one', 'Ta')
      press(editor, 'Backspace')
      editor.commands.undo()
      expect(lines(editor)).toEqual(BEFORE)
      expect(collectRevisions(editor.state.doc)).toEqual([])
    })
  })
})

describe('Backspace behind struck text', () => {
  it('and Delete before it step over a struck paragraph mark, then take the next character', async () => {
    for (const [key, left] of [
      ['Backspace', ['Alpha oneBeta two.', 'Tail']],
      ['Delete', ['Alpha one.eta two.', 'Tail']],
    ] as const) {
      const { accepted, rejected } = await outcomes(BODY, (editor) => {
        caret(editor, key === 'Delete' ? 'Alpha one.' : 'Beta', key === 'Delete' ? undefined : 0)
        press(editor, key)
        if (press(editor, key)) return
        // between two live characters the browser deletes itself
        const at = editor.state.selection.from
        editor.view.dispatch(editor.state.tr.delete(at - 1, at))
      })
      expect(accepted.lines, key).toEqual(left)
      expect(rejected.lines, key).toEqual(BEFORE)
    }
  })

  it('deletes a whole emoji, and Reject All puts it back', async () => {
    const family = '👨‍👩‍👧'
    const { xml, accepted, rejected } = await outcomes(p(`Hi 👍🏽${family}x`), (editor) => {
      caret(editor, 'x')
      editor.commands.deleteRange({ from: after(editor, 'x', 0), to: after(editor, 'x') })
      caret(editor, 'x')
      press(editor, 'Backspace')
    })
    expect(xml).toContain(`>${family}x</w:delText>`)
    expect(accepted.lines).toEqual(['Hi 👍🏽'])
    expect(rejected.lines).toEqual([`Hi 👍🏽${family}x`])
  })
})

it.each<[side: string, kind: string, missing?: string]>([
  ['after', 'inline'],
  ['before', 'inline'],
  ['after', 'anchor'],
  ['after', 'inline', 'missing'],
])('text typed in a caption %s its %s picture is a change', async (side, kind, missing) => {
  const at =
    kind === 'anchor'
      ? '<wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
      : ''
  const picture =
    `<w:r><w:drawing><wp:${kind}>${at}<wp:extent cx="914400" cy="914400"/>` +
    (at && '<wp:wrapTopAndBottom/>') +
    '<wp:docPr id="3" name="Picture 3"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="3" name="Picture 3"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill></pic:pic></a:graphicData></a:graphic>' +
    `</wp:${kind}></w:drawing></w:r>`
  const number = `<w:fldSimple w:instr=" SEQ Figure "><w:r><w:t>1</w:t></w:r></w:fldSimple>`
  const text = run('Figure ') + number + run(' Costs')
  const caption = side === 'after' ? picture + text : text + picture
  const { xml, accepted, rejected } = await outcomes(
    { bodyXml: `<w:p>${caption}</w:p>${p('Tail')}`, withImage: !missing },
    (editor) => {
      caret(editor, ' Costs')
      editor.commands.insertContent(' in May')
    },
  )
  expect(xml).toMatch(/<w:ins [^>]*w:author="Me"[^>]*><w:r>.*? in May<\/w:t><\/w:r><\/w:ins>/)
  for (const kept of [picture, number]) expect(xml).toContain(kept)
  expect(accepted.lines).toEqual(['Figure 1 Costs in May', 'Tail'])
  expect(rejected.lines).toEqual(['Figure 1 Costs', 'Tail'])
})

it.each([
  ['a caption', '<w:pStyle w:val="Caption"/>', 'Table ', ''],
  ['a caption numbered by chapter', '', 'Table ', '2'],
  ['a heading with a number', '<w:pStyle w:val="Heading1"/>', '', ''],
])('text typed in %s is a change, and Enter in it one too', async (_, pPr, label, chapter) => {
  const field = (code: string, result: string) =>
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
  const number =
    (chapter ? `${field('STYLEREF 1 \\s', chapter)}<w:r><w:noBreakHyphen/></w:r>` : '') +
    field(`SEQ Table \\* ARABIC${chapter ? ' \\s 1' : ''}`, '1')
  const body = `<w:p><w:pPr>${pPr}</w:pPr>${label && run(label)}${number}${run(' Costs')}</w:p>${p('Tail')}`
  const before = `${label}${chapter ? `${chapter}\u2011` : ''}1 Costs`
  const words = await outcomes(body, (editor) => {
    caret(editor, ' Costs')
    editor.commands.insertContent(' in May')
  })
  expect(words.xml).toMatch(/<w:ins [^>]*w:author="Me"[^>]*><w:r>.*? in May<\/w:t><\/w:r><\/w:ins>/)
  expect(words.xml).toContain(number)
  expect(words.accepted.lines).toEqual([`${before} in May`, 'Tail'])
  expect(words.rejected.lines).toEqual([before, 'Tail'])
  const split = await outcomes(body, (editor) => {
    caret(editor, ' Costs')
    press(editor, 'Enter')
    editor.commands.insertContent('More')
  })
  expect(split.accepted.lines).toEqual([before, 'More', 'Tail'])
  expect(split.rejected.lines).toEqual([before, 'Tail'])
})
