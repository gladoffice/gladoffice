// SPDX-License-Identifier: Apache-2.0
// The task set (README.md). A task is what a person would ask; its checks read the files the
// agent left with fflate alone, so a fault of our own reader cannot hide one of our writer.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'

/** the parts of an Office file, or null when it is missing or no zip */
export function parts(dir, name) {
  try {
    const zip = unzipSync(new Uint8Array(readFileSync(join(dir, name))))
    return Object.fromEntries(Object.entries(zip).map(([part, bytes]) => [part, strFromU8(bytes)]))
  } catch {
    return null
  }
}
const plain = (xml) =>
  xml
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
/** the paragraphs of a Word body or a slide: their text and their XML */
export const paragraphs = (xml = '', tag = 'w:p') =>
  [
    ...xml.matchAll(new RegExp('<' + tag + '[ >](?:(?!</' + tag + '>)[^])*</' + tag + '>', 'g')),
  ].map(([own]) => ({ text: plain(own), xml: own }))
/** the slides of a deck in the order they are shown */
export function slides(deck) {
  const list = deck?.['ppt/presentation.xml'] ?? ''
  const rels = deck?.['ppt/_rels/presentation.xml.rels'] ?? ''
  return [...list.matchAll(/<p:sldId [^>]*r:id="([^"]+)"/g)].map(([, id]) => {
    const rel = rels.match(new RegExp('<Relationship [^>]*Id="' + id + '"[^>]*>'))?.[0] ?? ''
    const part = 'ppt/' + rel.match(/Target="([^"]+)"/)?.[1]
    const own = deck[part.replace('slides/', 'slides/_rels/') + '.rels'] ?? ''
    const notes = own.match(/Target="\.\.\/(notesSlides\/[^"]+)"/)?.[1]
    return {
      xml: deck[part] ?? '',
      text: paragraphs(deck[part], 'a:p').map(({ text }) => text),
      notes: notes ? plain(deck['ppt/' + notes] ?? '') : '',
    }
  })
}
/** the cells of a workbook's sheet by address: { value, formula } */
export function cells(book, number = 1) {
  const shared = [...(book?.['xl/sharedStrings.xml'] ?? '').matchAll(/<si>([^]*?)<\/si>/g)].map(
    ([, si]) => plain(si),
  )
  const sheet = book?.['xl/worksheets/sheet' + number + '.xml'] ?? ''
  return Object.fromEntries(
    [...sheet.matchAll(/<c ([^>]*?)(?:\/>|>([^]*?)<\/c>)/g)].map(([, attrs, inner = '']) => {
      const raw = plain(inner.match(/<(?:v|is)>([^]*?)<\/(?:v|is)>/)?.[1] ?? '')
      // a shared formula stands in its first cell only: '' in the others
      const formula = inner.match(/<f(?:[^>]*\/>|[^>]*>([^]*?)<\/f>)/)
      return [
        attrs.match(/\br="([A-Z]+\d+)"/)?.[1],
        {
          value: /t="s"/.test(attrs) ? shared[Number(raw)] : raw,
          ...(formula ? { formula: plain(formula[1] ?? '') } : {}),
        },
      ]
    }),
  )
}
const answer = (dir) =>
  existsSync(join(dir, 'answer.txt')) ? readFileSync(join(dir, 'answer.txt'), 'utf8') : ''
/** a formula written without its result, which the program that opens the file works out */
const unknown = (cell) => cell?.formula !== undefined && cell.value === ''
/** a cell's formula, its marks for a fixed row or column left out */
const formula = (cell) => (cell?.formula ?? '').replace(/[$\s]/g, '').toUpperCase()
const near = (cell, wanted) => Math.abs(Number(cell?.value || Number.NaN) - wanted) < 0.005
const headed = (list, style, text) =>
  list.some(
    (p) => p.text.trim() === text && new RegExp('w:pStyle w:val="' + style, 'i').test(p.xml),
  )

/** "input" are fixtures copied into the task's folder, "write" files made there */
export const TASKS = [
  {
    id: 'docs-edit',
    prompt:
      'In report.docx, change "eighteen percent" to "19 percent" everywhere, and add at the very end a level 1 heading "Next steps" followed by one paragraph: "The wrapping trial ends in March." Save over report.docx. Everything else, the review comments included, stays as it is.',
    input: { 'report.docx': 'docs/13-comments.docx' },
    checks: (dir, before) => {
      const [was, now] = [before['report.docx'], parts(dir, 'report.docx')]
      const [old, list] = [was, now].map((p) => paragraphs(p?.['word/document.xml']))
      const text = list.map((p) => p.text).join('\n')
      const written = list.filter((p) => p.text.trim())
      return {
        replaced: !!text && !/eighteen percent/.test(text) && /19 percent/.test(text),
        heading: headed(list, 'Heading1', 'Next steps'),
        'paragraph last': written.at(-1)?.text.trim() === 'The wrapping trial ends in March.',
        'comments kept': now?.['word/comments.xml'] === was['word/comments.xml'],
        'comment ranges kept':
          (now?.['word/document.xml'].match(/<w:commentRangeStart/g)?.length ?? 0) ===
          was['word/document.xml'].match(/<w:commentRangeStart/g).length,
        'the rest as before': old.every((p) =>
          list.some((q) => q.text === p.text.replaceAll('eighteen percent', '19 percent')),
        ),
      }
    },
  },
  {
    id: 'docs-table',
    prompt:
      'In table.docx the first table lists regions by quarter. Add a row "Central" with 500, 510, 520 and 530 below West, with its total, in the look of the other rows. Save as table-2.docx and leave table.docx alone.',
    input: { 'table.docx': 'docs/03-tables-basic.docx' },
    checks: (dir, before) => {
      const first = (p) => p?.['word/document.xml'].match(/<w:tbl>[^]*?<\/w:tbl>/)?.[0] ?? ''
      const rows = (p) =>
        [...first(p).matchAll(/<w:tr[ >][^]*?<\/w:tr>/g)].map(([tr]) =>
          paragraphs(tr).map(({ text }) => text.trim()),
        )
      const [was, now] = [rows(before['table.docx']), rows(parts(dir, 'table-2.docx'))]
      return {
        'one row more': now.length === was.length + 1,
        'its numbers and total':
          JSON.stringify(now[5]) ===
          JSON.stringify(['Central', '500', '510', '520', '530', '2,060']),
        'other rows kept':
          now.length > 0 && was.every((row, i) => JSON.stringify(row) === JSON.stringify(now[i])),
        'source untouched':
          parts(dir, 'table.docx')?.['word/document.xml'] ===
          before['table.docx']['word/document.xml'],
      }
    },
  },
  {
    id: 'docs-new',
    prompt:
      'Make minutes.docx from minutes.md: real Word headings, list and table, not text that looks like them. Then write a PDF of it, minutes.pdf.',
    write: {
      'minutes.md':
        '# Site meeting\n\nHeld on **3 March 2026**.\n\n## Decisions\n\n1. Order the pumps\n2. Hire a surveyor\n\n## Costs\n\n| Item | Cost |\n| --- | --- |\n| Pumps | 4200 |\n| Survey | 900 |\n',
    },
    checks: (dir) => {
      const xml = parts(dir, 'minutes.docx')?.['word/document.xml'] ?? ''
      const list = paragraphs(xml)
      const pdf = join(dir, 'minutes.pdf')
      return {
        headings:
          headed(list, 'Heading1|Title', 'Site meeting') &&
          headed(list, 'Heading2|Heading1', 'Costs'),
        numbered: list.some(
          (p) => p.text === 'Hire a surveyor' && /<w:numPr>|w:pStyle/.test(p.xml),
        ),
        table: /<w:tbl>[^]*Survey[^]*<\/w:tbl>/.test(xml),
        'no Markdown signs left': list.length > 0 && !/\*\*|\| ---|^#/m.test(plain(xml)),
        pdf: existsSync(pdf) && readFileSync(pdf).subarray(0, 5).toString() === '%PDF-',
      }
    },
  },
  {
    id: 'sheet-new',
    prompt:
      'Make sales.xlsx from sales.csv: the four columns, then a column "Revenue" (units times price) and below the last row a total of the revenue. Both must be formulas, so that a changed price changes them.',
    write: {
      'sales.csv':
        'Product,Region,Units,Price\nLamp,North,12,19.5\nDesk,South,3,240\nChair,North,8,75.25\nShelf,West,5,60\n',
    },
    checks: (dir) => {
      const sheet = cells(parts(dir, 'sales.xlsx'))
      const total = Object.values(sheet).find((c) => /SUM/i.test(c.formula ?? ''))
      return {
        data: sheet.A2?.value === 'Lamp' && near(sheet.D4, 75.25),
        header: sheet.E1?.value === 'Revenue',
        'revenue formulas': [2, 3, 4, 5].every((row) =>
          new RegExp(`\\bC${row}\\*D${row}\\b|\\bD${row}\\*C${row}\\b|\\[`).test(
            formula(sheet['E' + row]),
          ),
        ),
        'no wrong revenue':
          !!sheet.E2 &&
          [
            ['E2', 234],
            ['E5', 300],
          ].every(([at, n]) => unknown(sheet[at]) || near(sheet[at], n)),
        'total formula':
          /\bE[12]:E5\b|\[|C2:C5.D2:D5|D2:D5.C2:C5/.test(formula(total)) &&
          (unknown(total) || near(total, 1856)),
      }
    },
  },
  {
    id: 'sheet-edit',
    prompt:
      'In budget.xlsx, on the first sheet, the quantity of the item "Laptops" is one more than it says. Correct it in the file, and write into answer.txt the new gross total of that sheet, a number with two decimals and nothing else.',
    input: { 'budget.xlsx': 'sheets/08-formulas-basic-shared.xlsx' },
    checks: (dir, before) => {
      const [was, now] = [cells(before['budget.xlsx']), cells(parts(dir, 'budget.xlsx'))]
      const row = Object.keys(was)
        .find((at) => was[at].value === 'Laptops')
        ?.slice(1)
      const gross = (sheet, from, to) => {
        let sum = 0
        for (let r = from; r <= to; r++)
          sum +=
            Number(sheet['B' + r].value) * Number(sheet['C' + r].value) * (1 + Number(was.B1.value))
        return sum
      }
      const total = Number(
        Object.keys(was)
          .find((at) => was[at].value === 'Total')
          ?.slice(1),
      )
      const wanted =
        gross(was, 4, total - 1) + Number(was['C' + row].value) * (1 + Number(was.B1.value))
      return {
        quantity: near(now['B' + row], Number(was['B' + row].value) + 1),
        'formulas kept': Object.keys(was).every(
          (at) => (was[at].formula === undefined) === (now[at]?.formula === undefined),
        ),
        'other inputs kept': Object.keys(was).every(
          (at) =>
            at === 'B' + row || was[at].formula !== undefined || was[at].value === now[at]?.value,
        ),
        answer: Math.abs(Number(answer(dir).trim().replaceAll(',', '')) - wanted) < 0.05,
      }
    },
  },
  {
    id: 'slides-edit',
    prompt:
      'In guide.pptx, on the slide titled "Support", change the phone number to +31 10 555 0199, add the speaker note "Mention the new number.", and move that slide directly after "Agenda". Save over guide.pptx.',
    input: { 'guide.pptx': 'slides/10-notes-sections-links.pptx' },
    checks: (dir, before) => {
      const [was, now] = [before['guide.pptx'], parts(dir, 'guide.pptx')].map(slides)
      const support = now.find((s) => s.text[0] === 'Support')
      const others = (list) =>
        list.filter((s) => s.text[0] !== 'Support').map((s) => s.text.join('\n'))
      return {
        moved: now[2]?.text[0] === 'Support',
        number: !!support?.text.some((t) => t.startsWith('Call +31 10 555 0199 (weekdays')),
        note: !!support?.notes.includes('Mention the new number.'),
        'other slides kept': JSON.stringify(others(now)) === JSON.stringify(others(was)),
        'links kept':
          (support?.xml.match(/<a:hlink/g)?.length ?? 0) === was[5].xml.match(/<a:hlink/g).length,
      }
    },
  },
  {
    id: 'slides-new',
    prompt:
      'Make cycling.pptx: a deck of five slides for a town council on why to build a protected cycle lane on Mill Street. Facts to use, and no other numbers: 11,200 people live within 1 km, 23 crashes in 5 years, cost 1.4 million euros, 9 months of work. The first slide is the title, the last says what the council is asked to decide. Check the deck for faults before you finish.',
    checks: (dir) => {
      const deck = slides(parts(dir, 'cycling.pptx'))
      const text = deck.map((s) => s.text.join(' ')).join('\n')
      const said = [/11[,. ]?200/, /\b23\b/, /1[.,]4/, /\b(9|nine)\b/i]
      const xml = deck.map((s) => s.xml).join('')
      return {
        'five slides': deck.length === 5,
        'each has text': deck.length > 0 && deck.every((s) => s.text.join('').trim().length > 10),
        'the four facts': said.every((fact) => fact.test(text)),
        'last asks': /decide|approve|vote|agree|decision/i.test(deck.at(-1)?.text.join(' ') ?? ''),
        'text is text': deck.length > 0 && !/lorem|click to add/i.test(plain(xml)),
      }
    },
  },
  {
    id: 'read-only',
    prompt:
      'Read deck.pptx and write into answer.txt the title of the slide that gives the price of a pallet, then on a second line that price. Change nothing in deck.pptx.',
    input: { 'deck.pptx': 'slides/10-notes-sections-links.pptx' },
    checks: (dir, before) => {
      const [title = '', price = ''] = answer(dir).trim().split(/\r?\n/)
      return {
        title: title.trim() === 'Rates and contracts',
        price: /^\u20AC\s?38\.?$/.test(price.trim()),
        'file untouched':
          JSON.stringify(parts(dir, 'deck.pptx')) === JSON.stringify(before['deck.pptx']),
      }
    },
  },
  {
    id: 'clean',
    prompt:
      'draft.docx goes to a customer. Save a copy as final.docx without the review comments and without the names of the people who worked on it. The text itself stays word for word.',
    input: { 'draft.docx': 'docs/13-comments.docx' },
    checks: (dir, before) => {
      const [was, now] = [before['draft.docx'], parts(dir, 'final.docx')]
      const text = (p) => paragraphs(p?.['word/document.xml']).map((q) => q.text)
      const names = [...was['word/comments.xml'].matchAll(/w:author="([^"]+)"/g)].map(([, n]) => n)
      const creator = was['docProps/core.xml']?.match(/<dc:creator>([^<]+)</)?.[1]
      const all = Object.values(now ?? {}).join('\n')
      return {
        'text kept': !!now && JSON.stringify(text(now)) === JSON.stringify(text(was)),
        'no comments': !!now && !/<w:comment[ >]|<w:commentReference/.test(all),
        'no names': !!now && [...names, creator].every((name) => !name || !all.includes(name)),
        'draft untouched': JSON.stringify(parts(dir, 'draft.docx')) === JSON.stringify(was),
      }
    },
  },
]
