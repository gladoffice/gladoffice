// SPDX-License-Identifier: Apache-2.0
// The save's field checks (docs/spec/docs-source-roundtrip.md, Every field written once):
// the writer is next's; after writing, no field is lost the editor's model did not remove, in
// the body (every block: paragraphs, table cells, text boxes) and around it (headers, footers,
// notes, comments). Else the save refuses.
import { parseDocx, readSections } from '@gladoffice/docx-engine'
import { blocksToPmDoc, pmDocOptions, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { checkAroundParts } from '@gladoffice/docs-core/editor/convert/around-check'
import { fieldModel } from '@gladoffice/docs-core/editor/convert/field-model'
import type { Editor } from '@tiptap/core'
import { deleteRow } from '@tiptap/pm/tables'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { after, editAndSave, finisher, run, saved } from './helpers/checked-save'

/** a complex field with instruction `instr` showing `result` */
const field = (instr: string, result: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${run(result)}` +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>'

describe('the fields of the parts around the body', () => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  /** a footer part's XML holding `inner`, its root declaring `decl` */
  const footerXml = (inner: string, decl = `xmlns:w="${W}"`) =>
    `<w:ftr ${decl}><w:p>${inner}</w:p></w:ftr>`
  /** a document whose footer (related as `footer`, named `name`) is `xml` */
  const withFooterXml = (xml: string, name = 'footer1.xml', body = run('Text')) =>
    buildDocx({
      bodyXml: `<w:p>${body}</w:p>`,
      extraParts: [
        {
          path: `word/${name}`,
          xml,
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
        },
      ],
      extraRels: `<Relationship Id="rIdF1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="${name}"/>`,
      sectPrExtra: '<w:footerReference w:type="default" r:id="rIdF1"/>',
    })
  const withFooter = (inner: string, name?: string) => withFooterXml(footerXml(inner), name)
  /** a document whose footnotes part holds the notes `notes` (id → inner XML) */
  const withNotes = (notes: Record<string, string>) =>
    buildDocx({
      bodyXml: `<w:p>${run('Text')}${Object.keys(notes)
        .map((id) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`)
        .join('')}</w:p>`,
      extraParts: [
        {
          path: 'word/footnotes.xml',
          xml: `<w:footnotes xmlns:w="${W}">${Object.entries(notes)
            .map(([id, inner]) => `<w:footnote w:id="${id}"><w:p>${inner}</w:p></w:footnote>`)
            .join('')}</w:footnotes>`,
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
        },
      ],
      extraRels:
        '<Relationship Id="rIdN1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>',
    })
  /**
   * the parts check of `written`, the writer's output for a save of `source` whose footer the
   * editor meant to read `meant` (PAGE_MARK and TOTAL_PAGES_MARK for its page fields)
   */
  const check = async (
    source: Uint8Array,
    written: Uint8Array,
    meant?: string | Parameters<typeof checkAroundParts>[2],
    /** the footnote references the editor holds, in order (the file's id; null: a new note) */
    notes?: (string | null)[],
  ) => {
    const parsed = await parseDocx(source)
    const doc: PmNode = notes
      ? {
          type: 'doc',
          content: [
            {
              type: 'docParagraph',
              content: notes.map((id) => ({ type: 'docNoteRef', attrs: { kind: 'footnote', id } })),
            },
          ],
        }
      : (blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as PmNode)
    checkAroundParts(
      parsed,
      written,
      meant === undefined ? {} : typeof meant === 'string' ? { footer: { text: meant } } : meant,
      fieldModel(doc),
    )
  }
  /**
   * `bytes` with the part `name` set to `xml` (related to the document as `type` when new, and
   * a header or footer referenced by the section unless `referenced` is false)
   */
  const withPart = (
    bytes: Uint8Array,
    name: string,
    xml: string,
    type?: string,
    referenced = true,
    id = 'rIdNew',
  ) => {
    const files = unzipSync(bytes)
    files[name] = strToU8(xml)
    if (type && referenced)
      files['word/document.xml'] = strToU8(
        strFromU8(files['word/document.xml']!).replace(
          /<w:sectPr[^>]*>/,
          (tag) => `${tag}<w:${type}Reference w:type="first" r:id="${id}"/>`,
        ),
      )
    if (type)
      files['word/_rels/document.xml.rels'] = strToU8(
        strFromU8(files['word/_rels/document.xml.rels']!).replace(
          '</Relationships>',
          `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${name.replace('word/', '')}"/></Relationships>`,
        ),
      )
    return zipSync(files)
  }
  /** a document whose comments part holds the comments `comments` (id → inner XML) */
  const withComments = (comments: Record<string, string>) =>
    buildDocx({
      bodyXml: `<w:p>${run('Text')}</w:p>`,
      extraParts: [
        {
          path: 'word/comments.xml',
          xml: `<w:comments xmlns:w="${W}">${Object.entries(comments)
            .map(
              ([id, inner]) =>
                `<w:comment w:id="${id}" w:author="A"><w:p>${inner}</w:p></w:comment>`,
            )
            .join('')}</w:comments>`,
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
        },
      ],
      extraRels:
        '<Relationship Id="rIdC1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>',
    })
  const PAGE = ''
  const PAGES = ''
  /** a footer paragraph's runs as the writer writes the editor's text `text` */
  const writtenOf = (text: string) =>
    text
      .split(/([])/)
      .map((piece) =>
        piece === PAGE
          ? field('PAGE', '1')
          : piece === PAGES
            ? field('NUMPAGES', '1')
            : piece && run(piece),
      )
      .join('')
  const refused = { check: expect.stringMatching(/header, footer or note/) }
  const date = field('DATE', '2026')
  const page = field('PAGE', '1')
  const simple = (instr: string, shown: string) =>
    `<w:fldSimple w:instr="${instr}"><w:r><w:t>${shown}</w:t></w:r></w:fldSimple>`

  it.each([
    ['its DATE frozen as text', date, run('2026 signed')],
    [
      'its DATE losing its end marker',
      date,
      date.replace(/<w:r><w:fldChar w:fldCharType="end"\/><\/w:r>$/, ''),
    ],
    ['a cross-reference to a bookmark named PAGE', field('REF PAGE', 'x'), page],
    ['a PAGE with a format switch', field('PAGE \\* ROMAN', 'i'), `${page}${run(' signed')}`],
    ['a lowercase page field', simple('page', '7'), run('7 signed')],
    [
      'its instruction rewritten (a scrubber)',
      field(`QUOTE "author='Alice'"`, 'x'),
      field(`QUOTE "author='Author'"`, 'x'),
    ],
  ])('a footer holding fields written with %s refuses', async (_, before, after_) => {
    for (const name of ['footer1.xml', 'foot.xml'])
      await expect(
        check(await withFooter(before, name), await withFooter(after_, name)),
      ).rejects.toMatchObject(refused)
  })

  it.each([
    ['its DATE kept, text beside it', date, `${date}${run(' signed')}`],
    [
      'a STYLEREF, text put before it (a watermark added)',
      field('STYLEREF "Heading 1"', 'H'),
      `${run('See ')}${field('STYLEREF "Heading 1"', 'H')}`,
    ],
  ])('a footer holding fields written anew with %s passes', async (_, before, after_) => {
    await expect(check(await withFooter(before), await withFooter(after_))).resolves.toBeUndefined()
  })

  it('a deleted footnote excuses only its own fields: a PAGEREF lost in another refuses', async () => {
    const pageref = field('PAGEREF Target \\h', '7')
    await expect(
      check(
        await withNotes({ '1': run('Plain'), '2': `${run('For details see ')}${pageref}` }),
        await withNotes({ '1': run('For details see 7') }),
        undefined,
        ['2'],
      ),
    ).rejects.toMatchObject(refused)
  })

  it('a comment whose text before its PAGEREF is edited passes', async () => {
    const pageref = field('PAGEREF Target \\h', '7')
    await expect(
      check(
        await withComments({ '0': `${run('See page ')}${pageref}` }),
        await withComments({ '0': `${run('Read page ')}${pageref}` }),
      ),
    ).resolves.toBeUndefined()
  })

  it('notes holding a DATE written otherwise refuse (a field moved to another note too)', async () => {
    await expect(
      check(
        await withNotes({ '1': date, '2': run('Two') }),
        await withNotes({ '1': run('One'), '2': date }),
      ),
    ).rejects.toMatchObject(refused)
  })

  it.each([
    ['frozen as text', { '1': run('2026 signed') }],
    ['its instruction rewritten', { '1': `${field('TIME', '2026')}${run(' signed')}` }],
  ])('a note holding a DATE, the DATE %s, refuses', async (_, notes) => {
    await expect(
      check(await withNotes({ '1': date }), await withNotes(notes)),
    ).rejects.toMatchObject(refused)
  })

  it.each([
    ['made a simple field', `${simple('DATE', '2026')}${run(' signed')}`],
    ['its text typed before it', `${run('Due on ')}${field('DATE', '')}`],
  ])('a note holding a DATE, %s, the field as it was, passes', async (_, note) => {
    await expect(
      check(await withNotes({ '1': `${run('Due ')}${date}` }), await withNotes({ '1': note })),
    ).resolves.toBeUndefined()
  })

  it('a note holding a DATE renumbered when a note is added before it passes', async () => {
    await expect(
      check(
        await withNotes({ '1': date }),
        await withNotes({ '1': run('New note'), '2': date }),
        undefined,
        [null, '1'],
      ),
    ).resolves.toBeUndefined()
  })

  it.each([
    ['frozen as text (a reply rebuilt it)', { '0': run('2026'), '1': run('Reply') }],
    ['its instruction rewritten', { '0': field('TIME', '2026') }],
    ['doubled', { '0': `${date}${date}` }],
    ['moved to another comment', { '0': run('2026'), '1': date }],
  ])('a comment holding a DATE, the DATE %s, refuses', async (_, comments) => {
    await expect(
      check(await withComments({ '0': date, '1': run('Other') }), await withComments(comments)),
    ).rejects.toMatchObject(refused)
  })

  it('a comment holding a DATE deleted passes', async () => {
    await expect(
      check(
        await withComments({ '0': date, '1': run('Other') }),
        await withComments({ '1': run('Other') }),
      ),
    ).resolves.toBeUndefined()
  })

  it('a first-page footer made with a live page number beside a SECTION footer showing 1 passes', async () => {
    const source = await withFooter(simple('SECTION', '1'))
    const written = withPart(source, 'word/footer2.xml', footerXml(writtenOf(PAGE)), 'footer')
    await expect(check(source, written, { footerFirst: { text: PAGE } })).resolves.toBeUndefined()
  })

  it('a comment beside one holding a DATE edited, the DATE comment as it was, passes', async () => {
    await expect(
      check(
        await withComments({ '0': date, '1': run('Other') }),
        await withComments({ '0': date, '1': run('Edited'), '2': run('Reply') }),
      ),
    ).resolves.toBeUndefined()
  })

  it('a footer the save does not address, its page number kept beside new text, passes (a watermark)', async () => {
    await expect(
      check(await withFooter(page), await withFooter(`${page}${run(' Draft')}`), {}),
    ).resolves.toBeUndefined()
  })

  it('a footer written with page numbers its own model does not hold refuses', async () => {
    await expect(
      check(await withFooter(page), await withFooter(writtenOf(`${PAGE}/${PAGE}`)), {
        footer: { text: `Page ${PAGE}` },
      }),
    ).rejects.toMatchObject(refused)
  })

  it('a header made from a model holding a page number, written without it, refuses', async () => {
    const source = await withFooter(run('Plain'))
    const options = { header: { text: `Page ${PAGE}` } }
    await expect(check(source, source, options)).rejects.toMatchObject(refused)
    const empty = withPart(
      source,
      'word/header9.xml',
      footerXml(run('Page ')).replace(/ftr/g, 'hdr'),
      'header',
    )
    await expect(check(source, empty, options)).rejects.toMatchObject(refused)
    const made = withPart(
      source,
      'word/header9.xml',
      footerXml(writtenOf(`Page ${PAGE}`)).replace(/ftr/g, 'hdr'),
      'header',
    )
    await expect(check(source, made, options)).resolves.toBeUndefined()
    // made with its page number but referenced by no section: lost on reopening
    const unreferenced = withPart(
      source,
      'word/header9.xml',
      footerXml(writtenOf(`Page ${PAGE}`)).replace(/ftr/g, 'hdr'),
      'header',
      false,
    )
    await expect(check(source, unreferenced, options)).rejects.toMatchObject(refused)
  })

  /** `bytes` with its document relationships edited by `edit` */
  const withRels = (bytes: Uint8Array, edit: (xml: string) => string) => {
    const files = unzipSync(bytes)
    const name = 'word/_rels/document.xml.rels'
    files[name] = strToU8(edit(strFromU8(files[name]!)))
    return zipSync(files)
  }
  const FOOTER_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer'

  it.each([
    [
      'two relationships to the footer',
      (xml: string) =>
        xml.replace(
          '</Relationships>',
          `<Relationship Id="rIdG" Type="${FOOTER_TYPE}" Target="footer1.xml"/></Relationships>`,
        ),
    ],
    [
      'a relationship id written twice',
      (xml: string) =>
        xml.replace(
          '</Relationships>',
          `<Relationship Id="rIdF1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
        ),
    ],
  ])('a package with %s: a footer holding a DATE written anew refuses', async (_, edit) => {
    const source = withRels(await withFooter(date), edit)
    const written = withRels(await withFooter(run('2026 Signed')), edit)
    await expect(check(source, written)).rejects.toMatchObject(refused)
    await expect(check(source, source)).resolves.toBeUndefined()
  })

  it('written relationships that do not parse, a footer holding a DATE written anew, refuse', async () => {
    const written = withRels(await withFooter(run('2026 Signed')), (xml) => `${xml}<broken`)
    await expect(check(await withFooter(date), written)).rejects.toMatchObject(refused)
  })

  it('a Strict package saved as it was (its units in points) passes', async () => {
    const strict = 'http://purl.oclc.org/ooxml/wordprocessingml/main'
    const files = unzipSync(await withFooter(`<w:pPr><w:spacing w:before="6pt"/></w:pPr>${date}`))
    for (const name of ['word/document.xml', 'word/footer1.xml'])
      files[name] = strToU8(strFromU8(files[name]!).replaceAll(W, strict))
    const source = zipSync(files)
    await expect(check(source, source)).resolves.toBeUndefined()
  })

  it('a footer with an old page number (w:pgNum), the save not addressing it, passes', async () => {
    await expect(
      check(
        await withFooter('<w:r><w:pgNum/></w:r>'),
        await withFooter(`<w:r><w:pgNum/></w:r>${run(' Draft')}`),
        {},
      ),
    ).resolves.toBeUndefined()
  })

  it('a header made for a watermark beside a footer made with a page number passes', async () => {
    const source = await buildDocx({ bodyXml: `<w:p>${run('Text')}</w:p>` })
    const header = withPart(
      source,
      'word/header1.xml',
      `<w:hdr xmlns:w="${W}"><w:p>${run('Draft')}</w:p></w:hdr>`,
      'header',
    )
    const both = withPart(
      header,
      'word/footer1.xml',
      footerXml(writtenOf(PAGE)),
      'footer',
      true,
      'rIdNew2',
    )
    await expect(
      check(source, both, {
        watermark: { text: 'Draft' } as never,
        footer: { text: PAGE },
      }),
    ).resolves.toBeUndefined()
  })

  /** a document whose footnotes part holds `notes` in this order, referred to in `refs` order */
  const withNoteOrder = (notes: [string, string][], refs: string[]) =>
    buildDocx({
      bodyXml: `<w:p>${run('Text')}${refs
        .map((id) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`)
        .join('')}</w:p>`,
      extraParts: [
        {
          path: 'word/footnotes.xml',
          xml: `<w:footnotes xmlns:w="${W}">${notes
            .map(([id, inner]) => `<w:footnote w:id="${id}"><w:p>${inner}</w:p></w:footnote>`)
            .join('')}</w:footnotes>`,
          contentType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
        },
      ],
      extraRels:
        '<Relationship Id="rIdN1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>',
    })

  it('notes stored out of order, renumbered when a note is added before them, pass', async () => {
    const time = field('TIME', '10:00')
    await expect(
      check(
        await withNoteOrder(
          [
            ['2', time],
            ['1', date],
          ],
          ['1', '2'],
        ),
        await withNoteOrder(
          [
            ['1', run('New')],
            ['2', date],
            ['3', time],
          ],
          ['1', '2', '3'],
        ),
        undefined,
        [null, '1', '2'],
      ),
    ).resolves.toBeUndefined()
  })

  it('comments holding fields written in another order, each as it was, pass', async () => {
    const time = field('TIME', '10:00')
    const source = await withComments({ '0': date, '1': time })
    const files = unzipSync(source)
    const xml = strFromU8(files['word/comments.xml']!)
    const [, head, first, second, tail] =
      /^(.*?)(<w:comment w:id="0".*?<\/w:comment>)(<w:comment w:id="1".*?<\/w:comment>)(.*)$/s.exec(
        xml,
      )!
    files['word/comments.xml'] = strToU8(`${head}${second}${first}${tail}`)
    await expect(check(source, zipSync(files))).resolves.toBeUndefined()
  })

  it('a footer whose page number the writer moves across its table refuses', async () => {
    const table = `<w:tbl><w:tr><w:tc><w:p>${run('Notice')}</w:p></w:tc></w:tr></w:tbl>`
    const footer = (...blocks: string[]) =>
      withFooterXml(`<w:ftr xmlns:w="${W}">${blocks.join('')}</w:ftr>`)
    const title = (s: string) => `<w:p>${run(s)}</w:p>`
    const pageLine = `<w:p>${writtenOf(`Page ${PAGE}`)}</w:p>`
    const model = {
      footer: {
        text: '',
        paras: [
          { runs: [{ text: 'Title 2' }] },
          { runs: [], cells: [{ paras: [[{ text: 'Notice' }]] }] },
          { runs: [{ text: `Page ${PAGE}` }] },
        ],
      } as never,
    }
    const source = await footer(title('Title'), table, pageLine)
    await expect(
      check(source, await footer(title('Title 2'), pageLine, table), model),
    ).rejects.toMatchObject(refused)
    await expect(
      check(source, await footer(title('Title 2'), table, pageLine), model),
    ).resolves.toBeUndefined()
  })

  it.each([
    [
      'a field in the result of another',
      `<w:fldSimple w:instr="REF Target"><w:r><w:t xml:space="preserve">See </w:t></w:r><w:fldSimple w:instr="DATE"><w:r><w:t>2026</w:t></w:r></w:fldSimple></w:fldSimple>`,
      /<w:fldSimple w:instr="DATE"/,
    ],
    [
      'a locked field',
      `<w:fldSimple w:instr="DATE" w:fldLock="true"><w:r><w:t>2026</w:t></w:r></w:fldSimple>`,
      /w:fldLock="true"/,
    ],
  ])(
    'a body paragraph holding %s, text typed beside it, keeps it or refuses',
    async (_, inner, kept) => {
      const outcome = await editAndSave(
        `<w:p>${run('Before ')}${inner}${run(' after')}</w:p>`,
        (editor) => {
          editor.commands.setTextSelection(after(editor, 'Before'))
          editor.commands.insertContent(' typed')
          editor.commands.setTextSelection(after(editor, 'after'))
          editor.commands.insertContent(' more')
        },
      )
      if (outcome.refused === undefined) expect(outcome.xml).toMatch(kept)
    },
  )

  it('a footer with two tables side by side, its page number kept in the second, passes', async () => {
    const tbl = (inner: string) => `<w:tbl><w:tr><w:tc><w:p>${inner}</w:p></w:tc></w:tr></w:tbl>`
    const footer = (title: string) =>
      withFooterXml(
        `<w:ftr xmlns:w="${W}"><w:p>${run(title)}</w:p>${tbl(run('Notice'))}${tbl(writtenOf(PAGE))}</w:ftr>`,
      )
    const model = {
      footer: {
        text: '',
        paras: [
          { runs: [{ text: 'Title 2' }] },
          { runs: [], cells: [{ paras: [[{ text: 'Notice' }]] }] },
          { runs: [], cells: [{ paras: [[{ text: PAGE }]] }] },
        ],
      } as never,
    }
    await expect(
      check(await footer('Title'), await footer('Title 2'), model),
    ).resolves.toBeUndefined()
  })

  it('a note holding a DATE deleted with its reference passes', async () => {
    await expect(
      check(
        await withNoteOrder(
          [
            ['1', date],
            ['2', run('Plain')],
          ],
          ['1', '2'],
        ),
        await withNoteOrder([['1', run('Plain')]], ['1']),
        undefined,
        ['2'],
      ),
    ).resolves.toBeUndefined()
  })

  it('a first-page footer made beside a footer holding a DATE, that one as it was, passes', async () => {
    const source = await withFooter(date)
    const written = withPart(source, 'word/footer2.xml', footerXml(run('Cover')), 'footer')
    await expect(
      check(source, written, { footerFirst: { text: 'Cover' } }),
    ).resolves.toBeUndefined()
  })

  it('a first-page footer whose own text holds the year a DATE beside it shows passes', async () => {
    const source = await withFooter(date)
    const written = withPart(
      source,
      'word/footer2.xml',
      footerXml(run('Annual report 2026')),
      'footer',
    )
    await expect(
      check(source, written, { footerFirst: { text: 'Annual report 2026' } }),
    ).resolves.toBeUndefined()
  })

  it('notes renumbered so that two ids trade places, each field at its reference, pass', async () => {
    await expect(
      check(
        await withNoteOrder(
          [
            ['1', date],
            ['2', run('Plain')],
          ],
          ['2', '1'],
        ),
        await withNoteOrder(
          [
            ['1', run('Plain edited')],
            ['2', date],
          ],
          ['1', '2'],
        ),
      ),
    ).resolves.toBeUndefined()
  })

  it('a link added beside a field saves (the link compared by its target)', async () => {
    const out = saved(
      await editAndSave(`<w:p>${run('Before ')}${date}${run(' after')}</w:p>`, (editor) => {
        const at = after(editor, 'Before', 0)
        editor
          .chain()
          .setTextSelection({ from: at, to: at + 'Before'.length })
          .setMark('link', { href: 'https://example.com/' })
          .run()
      }),
    )
    expect(out.xml).toContain('w:hyperlink')
    expect(out.xml).toContain('DATE')
  })

  it('a first-page footer sharing the default one’s part, changed alone, refuses', async () => {
    const source = await buildDocx({
      bodyXml: `<w:p>${run('Text')}</w:p>`,
      extraParts: [
        {
          path: 'word/footer1.xml',
          xml: footerXml(page),
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
        },
      ],
      extraRels: `<Relationship Id="rIdF1" Type="${FOOTER_TYPE}" Target="footer1.xml"/>`,
      sectPrExtra:
        '<w:footerReference w:type="default" r:id="rIdF1"/><w:footerReference w:type="first" r:id="rIdF1"/><w:titlePg/>',
    })
    const files = unzipSync(source)
    files['word/footer1.xml'] = strToU8(footerXml(writtenOf(`Total ${PAGES}`)))
    await expect(
      check(source, zipSync(files), { footerFirst: { text: `Total ${PAGES}` } }),
    ).rejects.toMatchObject(refused)
  })

  it('two relationships to the footer: a part made on unlinking refuses', async () => {
    const two = (xml: string) =>
      xml.replace(
        '</Relationships>',
        `<Relationship Id="rIdG" Type="${FOOTER_TYPE}" Target="footer1.xml"/></Relationships>`,
      )
    const source = withRels(await withFooter(date), two)
    const written = withPart(source, 'word/footer2.xml', footerXml(run('Dated 2026')), 'footer')
    await expect(check(source, written)).rejects.toMatchObject(refused)
  })

  it('a footer reference whose relationship is of another type: the footer written anew refuses', async () => {
    const styles = (xml: string) =>
      xml.replace(
        `Id="rIdF1" Type="${FOOTER_TYPE}"`,
        'Id="rIdF1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles"',
      )
    const source = withRels(await withFooter(date), styles)
    const written = withRels(await withFooter(run('2026 Signed')), styles)
    await expect(check(source, written)).rejects.toMatchObject(refused)
  })

  it('a footer whose page number the writer moves past its picture refuses', async () => {
    const picture = '<w:p><w:r><w:drawing><wp:inline/></w:drawing></w:r></w:p>'
    const footer = (...blocks: string[]) =>
      withFooterXml(
        `<w:ftr xmlns:w="${W}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">${blocks.join('')}</w:ftr>`,
      )
    const title = (s: string) => `<w:p>${run(s)}</w:p>`
    const pageLine = `<w:p>${writtenOf(`Page ${PAGE}`)}</w:p>`
    const model = {
      footer: {
        text: '',
        paras: [
          { runs: [{ text: 'Title 2' }] },
          { runs: [], lineOnly: true },
          { runs: [{ text: `Page ${PAGE}` }] },
        ],
      } as never,
    }
    const source = await footer(title('Title'), picture, pageLine)
    await expect(
      check(source, await footer(title('Title 2'), pageLine, picture), model),
    ).rejects.toMatchObject(refused)
    await expect(
      check(source, await footer(title('Title 2'), picture, pageLine), model),
    ).resolves.toBeUndefined()
  })

  it('a footer link held as a HYPERLINK field, written as its text, refuses', async () => {
    const link = field('HYPERLINK "https://example.com/guide"', 'User guide')
    await expect(
      check(await withFooter(`${run('See ')}${link}`), await withFooter(run('Read User guide'))),
    ).rejects.toMatchObject(refused)
  })

  /** two sections, the first with a header holding `inner`, the second showing it */
  const inheriting = (inner: string) =>
    buildDocx({
      bodyXml: `<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rIdH1"/></w:sectPr></w:pPr>${run('One')}</w:p><w:p>${run('Two')}</w:p>`,
      extraParts: [
        {
          path: 'word/header1.xml',
          xml: `<w:hdr xmlns:w="${W}"><w:p>${inner}</w:p></w:hdr>`,
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
        },
      ],
      extraRels: `<Relationship Id="rIdH1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>`,
    })
  /** `source` with the second section's own header, holding `inner` (unlinked) */
  const unlinked = (source: Uint8Array, inner: string) => {
    const files = unzipSync(source)
    const doc = strFromU8(files['word/document.xml']!)
    const last = doc.lastIndexOf('<w:sectPr>') + '<w:sectPr>'.length
    files['word/document.xml'] = strToU8(
      `${doc.slice(0, last)}<w:headerReference w:type="default" r:id="rIdH2"/>${doc.slice(last)}`,
    )
    files['word/header2.xml'] = strToU8(`<w:hdr xmlns:w="${W}"><w:p>${inner}</w:p></w:hdr>`)
    return withRels(zipSync(files), (xml) =>
      xml.replace(
        '</Relationships>',
        '<Relationship Id="rIdH2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header2.xml"/></Relationships>',
      ),
    )
  }

  it('a header unlinked from one holding a DOCPROPERTY, written with its text, refuses', async () => {
    const source = await inheriting(field('DOCPROPERTY Title', 'Annual Report'))
    await expect(
      check(source, unlinked(source, run('Annual Report – Draft')), {
        header: { text: 'Annual Report – Draft' },
      }),
    ).rejects.toMatchObject(refused)
  })

  it('a header unlinked from one holding a STYLEREF, written with it live, passes', async () => {
    const styleRef = field('STYLEREF "Heading 1"', 'Intro')
    const source = await inheriting(styleRef)
    await expect(
      check(source, unlinked(source, styleRef), { header: { text: 'Intro' } }),
    ).resolves.toBeUndefined()
  })

  it('a note edited beside one referred to from a nested table, its PAGEREF kept, passes', async () => {
    const notesDoc = (two: string) =>
      buildDocx({
        bodyXml: `<w:tbl><w:tr><w:tc><w:tbl><w:tr><w:tc><w:p>${run('In')}<w:r><w:footnoteReference w:id="1"/></w:r></w:p></w:tc></w:tr></w:tbl><w:p/></w:tc></w:tr></w:tbl><w:p>${run('Text')}<w:r><w:footnoteReference w:id="2"/></w:r></w:p>`,
        extraParts: [
          {
            path: 'word/footnotes.xml',
            xml: `<w:footnotes xmlns:w="${W}"><w:footnote w:id="1"><w:p>${field('PAGEREF Intro', '3')}</w:p></w:footnote><w:footnote w:id="2"><w:p>${run(two)}</w:p></w:footnote></w:footnotes>`,
            contentType:
              'application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml',
          },
        ],
        extraRels:
          '<Relationship Id="rIdN1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>',
      })
    await expect(
      check(await notesDoc('Tow'), await notesDoc('Two'), undefined, ['2']),
    ).resolves.toBeUndefined()
  })

  describe('every field of a block, as it was or as the editor changed it', () => {
    const nested = `<w:fldSimple w:instr="REF Target"><w:r><w:t xml:space="preserve">See </w:t></w:r>${simple('DATE', '2026')}</w:fldSimple>`
    const lockedDate = `<w:fldSimple w:instr="DATE" w:fldLock="true"><w:r><w:t>2026</w:t></w:r></w:fldSimple>`
    const dropdown =
      '<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="Color"/><w:enabled/><w:ddList><w:listEntry w:val="Blue"/><w:listEntry w:val="Green"/></w:ddList></w:ffData></w:fldChar></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> FORMDROPDOWN </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      `${run('Blue')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
    const merge = field('MERGEFIELD Name', '«Name»')
    const xe = `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> XE "Dog" \\t "See Hound" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`
    const control = (inner: string) =>
      `<w:sdt><w:sdtPr><w:id w:val="5"/></w:sdtPr><w:sdtContent><w:p>${run('Title')}</w:p><w:p>${run('Before ')}${inner}${run(' after')}</w:p></w:sdtContent></w:sdt>`
    const cell = (inner: string) =>
      `<w:tbl><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid><w:tr><w:tc><w:p>${run('Before ')}${inner}${run(' after')}</w:p></w:tc></w:tr></w:tbl><w:p/>`
    const plain = (inner: string) => `<w:p>${run('Before ')}${inner}${run(' after')}</w:p>`

    it.each([
      ['a field in another, in a content control', control(nested), /w:instr="DATE"/],
      ['a locked field, in a content control', control(lockedDate), /w:fldLock="true"/],
      ['a dropdown beside a DATE, in a table cell', cell(`${date}${dropdown}`), /w:ddList/],
      ['a MERGEFIELD beside a DATE, in a table cell', cell(`${date}${merge}`), /MERGEFIELD Name/],
      ['an index entry with a cross-reference beside a DATE', plain(`${date}${xe}`), /See Hound/],
    ])('%s, text typed on both sides, is kept or refuses', async (_, body, kept) => {
      const outcome = await editAndSave(body, (editor) => {
        editor.commands.setTextSelection(after(editor, 'Before'))
        editor.commands.insertContent(' typed')
        editor.commands.setTextSelection(after(editor, 'after'))
        editor.commands.insertContent(' more')
      })
      if (outcome.refused === undefined) expect(outcome.xml).toMatch(kept)
    })

    it('a caption number in a text box written as its text refuses', async () => {
      const box = `<w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="width:100pt;height:40pt"><v:textbox><w:txbxContent><w:p>${run('Figure ')}${simple(' SEQ Figure \\* ARABIC ', '1')}</w:p></w:txbxContent></v:textbox></v:shape></w:pict></w:r>`
      const outcome = await editAndSave(
        `<w:p>${run('Caption ')}${box}</w:p><w:p>${run('Text')}</w:p>`,
        (editor) => {
          editor.commands.setTextSelection(after(editor, 'Text'))
          editor.commands.insertContent(' more')
        },
        finisher((xml) =>
          xml.replace(/<w:fldSimple w:instr=" SEQ Figure \\\* ARABIC ">(.*?)<\/w:fldSimple>/, '$1'),
        ),
      )
      expect(outcome.refused).toMatch(/does not show changed/)
    })
  })

  it('a note holding a DATE, its text edited and the DATE kept, passes', async () => {
    await expect(
      check(
        await withNotes({ '1': `${run('See ')}${date}`, '2': run('Two') }),
        await withNotes({ '1': `${run('Now see ')}${date}${run(' again')}`, '2': run('Too') }),
      ),
    ).resolves.toBeUndefined()
  })

  it('a footer made beside one holding a DATE (unlinking) refuses', async () => {
    const source = await withFooter(date)
    const files = unzipSync(source)
    files['word/footer2.xml'] = strToU8(footerXml(run('2026')))
    files['word/_rels/document.xml.rels'] = strToU8(
      strFromU8(files['word/_rels/document.xml.rels']!).replace(
        '</Relationships>',
        '<Relationship Id="rIdF2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer2.xml"/></Relationships>',
      ),
    )
    await expect(check(source, zipSync(files))).rejects.toMatchObject(refused)
  })

  it('a footer part holding a DATE that is gone refuses', async () => {
    await expect(
      check(await withFooter(date), await buildDocx({ bodyXml: `<w:p>${run('Text')}</w:p>` })),
    ).rejects.toMatchObject(refused)
  })

  it.each([
    [
      'a PAGE under a second prefix for the Word namespace',
      footerXml(
        '<v:r><v:fldChar v:fldCharType="begin"/></v:r><v:r><v:instrText> PAGE </v:instrText></v:r><v:r><v:fldChar v:fldCharType="separate"/></v:r><v:r><v:fldChar v:fldCharType="end"/></v:r>',
        `xmlns:w="${W}" xmlns:v="${W}"`,
      ),
    ],
    [
      'a field under a prefix the reader does not know',
      footerXml(
        '<文:fldSimple 文:instr="DATE"><文:r><文:t>2026</文:t></文:r></文:fldSimple>',
        `xmlns:w="${W}" xmlns:文="${W}"`,
      ),
    ],
    ['a part that does not parse (a trailing token)', `${footerXml(run('Draft'))}<broken`],
    ['a part with two roots', `${footerXml(run('Draft'))}${footerXml(run('More'))}`],
    ['a part with an element left open', footerXml(`<w:r><w:t>Draft</w:r>`)],
    [
      'a page number whose code is a CDATA section (the reader shows it as text)',
      footerXml(
        `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText><![CDATA[PAGE]]></w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('7')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`,
      ),
    ],
    [
      'a page number and a count as two simple fields (the reader reads one)',
      footerXml(`<w:fldSimple w:instr="PAGE"/>${run(' of ')}${simple('NUMPAGES', '2')}`),
    ],
    [
      'a DATE whose other attribute reads like a page number',
      footerXml(
        `<w:fldSimple x:label=" w:instr='PAGE'" w:instr="DATE"><w:r><w:t>2026</w:t></w:r></w:fldSimple>`,
        `xmlns:w="${W}" xmlns:x="urn:x"`,
      ),
    ],
    [
      'a locked page number',
      footerXml(
        `<w:fldSimple w:instr="PAGE" w:fldLock="true"><w:r><w:t>9</w:t></w:r></w:fldSimple>`,
      ),
    ],
    [
      'a tracked change of a DATE into a PAGE',
      footerXml(
        `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:del w:id="1" w:author="A"><w:r><w:delInstrText>DATE</w:delInstrText></w:r></w:del><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('1')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`,
      ),
    ],
    [
      'a field whose instruction is written twice',
      footerXml(`<w:fldSimple w:instr="DATE" w:instr="PAGE"><w:r><w:t>1</w:t></w:r></w:fldSimple>`),
    ],
    // the header reader reads it as text: written anew, it would freeze
    ['a page field written with a character reference', footerXml(simple('P&#65;GE', '7'))],
    [
      'a field whose instruction is written twice under two prefixes',
      footerXml(
        `<w:fldSimple w:instr="PAGE" x:instr="DATE"><w:r><w:t>1</w:t></w:r></w:fldSimple>`,
        `xmlns:w="${W}" xmlns:x="${W}"`,
      ),
    ],
    ['text holding the page placeholder', footerXml(run('Status &#xE001;'))],
  ])('a footer with %s, changed, refuses', async (_, xml) => {
    const source = await withFooterXml(xml)
    // what the editor showed of it, written with its page numbers as it meant them
    const shown = (await parseDocx(source)).hfParts?.['rIdF1']?.text ?? ''
    await expect(
      check(source, await withFooter(writtenOf(`signed ${shown}`)), `signed ${shown}`),
    ).rejects.toMatchObject(refused)
  })

  // the fields are compared by instruction, lock and nesting: a revision around one, or a
  // field code of no field, is not a field
  it.each([
    [
      'a page number beside a field code of no field',
      footerXml(`${simple('PAGE', '1')}<w:r><w:instrText>DATE</w:instrText></w:r>`),
    ],
    [
      'a page number in a tracked insertion',
      footerXml(`<w:ins w:id="4" w:author="E">${page}</w:ins>`),
    ],
    [
      'a page number whose result holds tracked changes',
      footerXml(
        `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:ins w:id="1" w:author="E">${run('1')}</w:ins><w:del w:id="2" w:author="E"><w:r><w:delText>2</w:delText></w:r></w:del><w:r><w:fldChar w:fldCharType="end"/></w:r>`,
      ),
    ],
  ])('a footer with %s, written anew with its page number, passes', async (_, xml) => {
    const source = await withFooterXml(xml)
    const shown = (await parseDocx(source)).hfParts?.['rIdF1']?.text ?? ''
    await expect(
      check(source, await withFooter(writtenOf(`signed ${shown}`)), `signed ${shown}`),
    ).resolves.toBeUndefined()
  })

  it.each([
    [
      'a page number inserted',
      page,
      `${page}${run(' of ')}${field('NUMPAGES', '2')}`,
      `${PAGE} of ${PAGES}`,
    ],
    ['a page number removed', `${page}${field('NUMPAGES', '2')}`, page, PAGE],
    ['a page number, text added', page, `${run('Page ')}${page}`, `Page ${PAGE}`],
    [
      "Word's page number (PAGE \\* MERGEFORMAT), text added",
      field('PAGE   \\* MERGEFORMAT', '1'),
      `${run('Page ')}${page}`,
      `Page ${PAGE}`,
    ],
    ['a single-quoted namespace, its page number removed', '', run('x'), 'x'],
    [
      'a page number unlocked in so many words, text added',
      `<w:fldSimple w:instr="PAGE" w:fldLock="false"><w:r><w:t>1</w:t></w:r></w:fldSimple>`,
      `${run('Page ')}${page}`,
      `Page ${PAGE}`,
    ],
    ['a footer without fields written anew', run('Draft'), run('Confidential'), undefined],
    [
      'text that reads like field markup',
      run('Example fldCharType="begin"'),
      run('Signed'),
      undefined,
    ],
    ['a footer with a DATE kept as it was', date, date, undefined],
  ])('%s passes', async (name, before, after_, meant) => {
    const source = name.startsWith('a single-quoted')
      ? await withFooterXml(`<w:ftr xmlns:w='${W}'><w:p>${page}</w:p></w:ftr>`)
      : await withFooter(before)
    await expect(check(source, await withFooter(after_), meant)).resolves.toBeUndefined()
  })

  it.each([
    ['no footer', undefined],
    ['a count it did not mean', `Page ${PAGE}`],
    ['the page number and the count the other way round', `${PAGES} of ${PAGE}`],
  ])(
    'a page-only footer written with page fields the editor did not mean (%s) refuses',
    async (_, meant) => {
      await expect(
        check(await withFooter(page), await withFooter(writtenOf(`${PAGE} of ${PAGES}`)), meant),
      ).rejects.toMatchObject(refused)
    },
  )

  it('a body edit saved through the app keeps a Strict footer holding a DATE (its units in points)', async () => {
    const strict = 'http://purl.oclc.org/ooxml/wordprocessingml/main'
    const files = unzipSync(
      await buildDocx({
        bodyXml: `<w:p>${run('Text')}</w:p>`,
        extraParts: [
          {
            path: 'word/footer1.xml',
            xml: footerXml(`<w:pPr><w:spacing w:before="6pt"/></w:pPr>${date}`),
            contentType:
              'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
          },
        ],
        extraRels:
          '<Relationship Id="rIdF1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>',
        sectPrExtra: '<w:footerReference w:type="default" r:id="rIdF1"/>',
      }),
    )
    for (const name of ['word/document.xml', 'word/footer1.xml'])
      files[name] = strToU8(strFromU8(files[name]!).replaceAll(W, strict))
    const out = saved(
      await editAndSave(zipSync(files), (editor) => {
        editor.commands.setTextSelection(after(editor, 'Text'))
        editor.commands.insertContent(' more')
      }),
    )
    expect(out.xml).toContain('Text more')
  })

  it('a body chart part named like a footer, changed, leaves the footer alone', async () => {
    const source = await withFooter(date)
    const files = unzipSync(source)
    files['word/charts/footer-summary.xml'] = strToU8('<c:chartSpace xmlns:c="urn:c"/>')
    await expect(check(source, zipSync(files))).resolves.toBeUndefined()
  })

  it('a body edit saved through the app keeps a footer holding a DATE', async () => {
    const out = saved(
      await editAndSave(
        {
          bodyXml: `<w:p>${run('Text')}</w:p>`,
          extraParts: [
            {
              path: 'word/footer1.xml',
              xml: footerXml(date),
              contentType:
                'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
            },
          ],
          extraRels:
            '<Relationship Id="rIdF1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>',
          sectPrExtra: '<w:footerReference w:type="default" r:id="rIdF1"/>',
        },
        (editor) => {
          editor.commands.setTextSelection(after(editor, 'Text'))
          editor.commands.insertContent(' more')
        },
      ),
    )
    expect(out.xml).toContain('Text more')
  })
})

describe('a field the editor deleted goes; any other stays', () => {
  const simple = (instr: string, shown: string, extra = '') =>
    `<w:fldSimple w:instr="${instr}"${extra}><w:r><w:t>${shown}</w:t></w:r></w:fldSimple>`
  const date = field('DATE', '2026')

  it('the last field of a paragraph deleted saves', async () => {
    const out = saved(
      await editAndSave(`<w:p>${run('Text ')}${date}</w:p>`, (editor) => {
        editor.commands.deleteRange({ from: after(editor, 'Text '), to: after(editor, '2026') })
      }),
    )
    expect(out.xml).not.toMatch(/DATE/)
  })

  it('a locked DATE deleted saves, the text around it kept', async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${run('See ')}${simple('DATE', '2026', ' w:fldLock="true"')}${run(' today.')}</w:p>`,
        (editor) => {
          editor.commands.deleteRange({ from: after(editor, 'See '), to: after(editor, '2026') })
        },
      ),
    )
    expect(out.xml).not.toMatch(/DATE/)
    expect(out.xml).toContain('today.')
  })

  it('a paragraph holding a DATE deleted saves', async () => {
    const out = saved(
      await editAndSave(`<w:p>${run('Keep')}</w:p><w:p>${run('Gone ')}${date}</w:p>`, (editor) => {
        editor.commands.deleteRange({ from: after(editor, 'Keep'), to: after(editor, '2026') + 1 })
      }),
    )
    expect(out.xml).not.toMatch(/DATE/)
  })

  it('a DATE the writer wrote as its text refuses', async () => {
    const outcome = await editAndSave(
      `<w:p>${run('Text ')}${date}</w:p>`,
      (editor) => {
        editor.commands.setTextSelection(after(editor, 'Text'))
        editor.commands.insertContent('!')
      },
      finisher((xml) =>
        xml.replace(
          /<w:r><w:fldChar w:fldCharType="begin"\/>[\s\S]*?w:fldCharType="end"\/><\/w:r>/,
          run('2026'),
        ),
      ),
    )
    expect(outcome.refused).toMatch(/lost/)
  })

  /** the paragraph holding `text` aligned `align` */
  const align = (editor: Editor, text: string, to = 'center') => {
    const at = after(editor, text, 0)
    const $at = editor.state.doc.resolve(at)
    const pos = $at.before($at.depth)
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(pos, undefined, { ...$at.parent.attrs, align: to }),
    )
  }
  const cell = (inner: string, props = '') =>
    `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/>${props}</w:tcPr><w:p>${inner}</w:p></w:tc>`
  const table = (rows: string[][]) =>
    `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>${rows
      .map((cells) => `<w:tr>${cells.join('')}</w:tr>`)
      .join('')}</w:tbl>`

  it('a formula under a vertically merged cell, its paragraph centred, is not excused by the merge', async () => {
    const body =
      table([
        [cell(run('A'), '<w:vMerge w:val="restart"/>'), cell(run('42'))],
        [cell('', '<w:vMerge/>'), cell(field('=SUM(ABOVE)', 'S42'))],
      ]) + `<w:p>${run('After')}</w:p>`
    const outcome = await editAndSave(body, (editor) => align(editor, 'S42'))
    // what the writer wrote decides; the check never lets the formula go unexplained
    if (outcome.refused === undefined) expect(outcome.xml).toMatch(/=SUM\(ABOVE\)/)
  })

  it('a caption lost in a table cell is not hidden by a new caption elsewhere', async () => {
    const seq = field('SEQ Figure \\* ARABIC', '1')
    const outcome = await editAndSave(
      `${table([[cell(`${run('Figure ')}${seq}`), cell(run('x'))]])}<w:p>${run('After')}</w:p>`,
      (editor) => {
        editor.commands.insertContentAt(after(editor, 'After'), {
          type: 'text',
          text: '2',
          marks: [{ type: 'instrField', attrs: { instr: 'SEQ Figure \\* ARABIC' } }],
        })
      },
      finisher((xml) =>
        xml.replace(
          /<w:r><w:fldChar w:fldCharType="begin"\/>[\s\S]*?w:fldCharType="end"\/><\/w:r>/,
          run('1'),
        ),
      ),
    )
    expect(outcome.refused).toMatch(/lost/)
  })

  it('a link folded into a field, written as plain text, refuses', async () => {
    const link = field('HYPERLINK "https://example.com/guide"', 'User guide')
    const outcome = await editAndSave(
      `${table([[cell(link), cell(run('x'))]])}<w:p>${run('After')}</w:p>`,
      // next's writer writes a table cell's folded link as its text
      (editor) => align(editor, 'User guide'),
    )
    expect(outcome.refused).toMatch(/link lost/)
  })

  it('a link folded into a field, its paragraph centred, saves as a link', async () => {
    const link = field('HYPERLINK "https://example.com/guide"', 'User guide')
    saved(await editAndSave(`<w:p>${link}</w:p>`, (editor) => align(editor, 'User guide')))
  })

  it('a body under the wml: prefix, saved unchanged, keeps its DATE', async () => {
    const files = unzipSync(await buildDocx({ bodyXml: `<w:p>${run('Text ')}${date}</w:p>` }))
    files['word/document.xml'] = strToU8(
      strFromU8(files['word/document.xml']!)
        .replaceAll('xmlns:w=', 'xmlns:wml=')
        .replace(/(<\/?)w:/g, '$1wml:')
        .replace(/ w:/g, ' wml:'),
    )
    saved(await editAndSave(zipSync(files), () => {}))
  })

  const checkBox = (data: string) =>
    `<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="C"/><w:enabled/>${data}</w:ffData></w:fldChar></w:r>` +
    '<w:r><w:instrText xml:space="preserve"> FORMCHECKBOX </w:instrText></w:r>' +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'

  it('a check box deleted saves', async () => {
    const out = saved(
      await editAndSave(
        `<w:p>${run('Before ')}${checkBox('<w:checkBox><w:default w:val="0"/></w:checkBox>')}${run(' Agree')}</w:p>`,
        (editor) => {
          editor.commands.deleteRange({
            from: after(editor, 'Before '),
            to: after(editor, ' Agree', 0),
          })
        },
      ),
    )
    expect(out.xml).not.toMatch(/FORMCHECKBOX/)
  })

  it('a check box written <w:checkBox/>, its label edited, saves', async () => {
    saved(
      await editAndSave(`<w:p>${checkBox('<w:checkBox/>')}${run(' Agree')}</w:p>`, (editor) => {
        editor.commands.setTextSelection(after(editor, 'Agree'))
        editor.commands.insertContent('d')
      }),
    )
  })

  it('a field lost in a table cell is not hidden by the same field written twice elsewhere', async () => {
    const outcome = await editAndSave(
      `${table([[cell(field('MERGEFIELD Customer', '«Customer»')), cell(run('x'))]])}<w:p>${run('Ship to ')}</w:p>`,
      (editor) => {
        align(editor, '«Customer»')
        const at = after(editor, 'Ship to ')
        editor.commands.insertContentAt(at, {
          type: 'text',
          text: '«Customer»',
          marks: [{ type: 'instrField', attrs: { instr: 'MERGEFIELD Customer' } }],
        })
        editor.commands.setTextSelection({ from: at, to: at + 6 })
        editor.commands.setMark('bold')
      },
    )
    // next's writer writes the cell's field as its text and the bolded one as two fields
    expect(outcome.refused).toMatch(/did not make|lost/)
  })

  it('a link folded into a field, written as text, is not hidden by a link elsewhere', async () => {
    const url = 'https://example.com/guide'
    const outcome = await editAndSave(
      `${table([[cell(field(`HYPERLINK "${url}"`, 'User guide')), cell(run('x'))]])}<w:p>${run('After')}</w:p>`,
      (editor) => {
        align(editor, 'User guide')
        editor.commands.setTextSelection({
          from: after(editor, 'After', 0),
          to: after(editor, 'After'),
        })
        editor.commands.setMark('link', { href: url })
      },
    )
    expect(outcome.refused).toMatch(/link lost/)
  })

  it('a table row holding a formula deleted saves, a DATE in another row kept', async () => {
    const out = saved(
      await editAndSave(
        `${table([
          [cell(date), cell(run('a'))],
          [cell(field('=SUM(ABOVE)', '42')), cell(run('b'))],
        ])}<w:p>${run('After')}</w:p>`,
        (editor) => {
          editor.commands.setTextSelection(after(editor, 'b'))
          deleteRow(editor.state, editor.view.dispatch)
        },
      ),
    )
    expect(out.xml).not.toMatch(/SUM/)
    expect(out.xml).toMatch(/DATE/)
  })

  it('a body without fields saved with a paragraph edited saves', async () => {
    saved(
      await editAndSave(`<w:p>${run('Text')}</w:p>`, (editor) => {
        editor.commands.setTextSelection(after(editor, 'Text'))
        editor.commands.insertContent('!')
      }),
    )
  })
})
