// SPDX-License-Identifier: Apache-2.0
// A link target reaches the document only through the allowlist the Markdown lane
// uses (http, https, mailto, internal bookmarks): pasted HTML, AI output and an
// opened .docx turn any other target into plain text, and rendered HTML (split
// view, HTML export) carries only safe targets.
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildBlankDocx, parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { editorExtensions } from '../src/editor/extensions'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { runSpanSpecs } from '../src/editor/protected-render'
import { linkRangeAt, removeLink, safeLinkHref } from '../src/editor/link-actions'
import { parseHtmlFragment, parseInlineFragment, serializeRangeToHtml } from '../src/ai/protocol'

;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

const editors: Editor[] = []
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy()
  document.body.replaceChildren()
})

function editor() {
  const element = document.body.appendChild(document.createElement('div'))
  const e = new Editor({ element, extensions: editorExtensions })
  editors.push(e)
  return e
}

const UNSAFE = [
  'javascript:alert(document.domain)',
  ' JaVaScRiPt:alert(1)',
  'file:///etc/passwd',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:msgbox(1)',
  'ms-word:ofe|u|https://x.example/a.docx',
  '../relative/path.pdf',
]
const SAFE = ['https://example.com/a?b=1', 'http://example.com/', 'mailto:a@example.com', '#_Toc1']

function linkHrefs(e: Editor): string[] {
  const out: string[] = []
  e.state.doc.descendants((n) => {
    for (const m of n.marks) if (m.type.name === 'link') out.push(String(m.attrs.href))
  })
  return out
}

function linksIn(nodes: PmNode[]): string[] {
  const out: string[] = []
  const walk = (n: PmNode) => {
    for (const m of n.marks ?? []) if (m.type === 'link') out.push(String(m.attrs?.href))
    for (const c of n.content ?? []) walk(c)
  }
  nodes.forEach(walk)
  return out
}

it('Docs link allowlist accepts http, https, mailto and bookmarks only', () => {
  for (const href of UNSAFE) expect(safeLinkHref(href)).toBeNull()
  for (const href of SAFE) expect(safeLinkHref(href)).toBe(href)
  expect(safeLinkHref('#')).toBeNull()
})

it('Docs paste turns links with unsafe targets into plain text', () => {
  const e = editor()
  const anchors = [...UNSAFE, ...SAFE]
    .map((href, i) => `<a href="${href.replace(/"/g, '&quot;').replace(/</g, '&lt;')}">t${i}</a>`)
    .join(' ')
  e.view.pasteHTML(`<p>${anchors}</p>`)
  expect(linkHrefs(e).sort()).toEqual([...SAFE].sort())
  for (let i = 0; i < UNSAFE.length; i++) expect(e.state.doc.textContent).toContain(`t${i}`)
})

it('Docs AI output turns links with unsafe targets into plain text', () => {
  const html = UNSAFE.concat(SAFE)
    .map((href) => `<a href="${href.replace(/"/g, '&quot;').replace(/</g, '&lt;')}">x</a>`)
    .join(' ')
  expect(linksIn(parseInlineFragment(html)).sort()).toEqual([...SAFE].sort())
  expect(linksIn(parseHtmlFragment(`<p>${html}</p>`, {} as never)).sort()).toEqual([...SAFE].sort())
})

async function docxWithLink(target: string): Promise<Uint8Array> {
  const files = unzipSync(await buildBlankDocx())
  files['word/_rels/document.xml.rels'] = strToU8(
    strFromU8(files['word/_rels/document.xml.rels']!).replace(
      '</Relationships>',
      `<Relationship Id="rId77" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${target}" TargetMode="External"/></Relationships>`,
    ),
  )
  files['word/document.xml'] = strToU8(
    strFromU8(files['word/document.xml']!).replace(
      /<w:body>/,
      '<w:body><w:p><w:hyperlink r:id="rId77"><w:r><w:t>Click me</w:t></w:r></w:hyperlink></w:p>',
    ),
  )
  return zipSync(files)
}

it('Docs import keeps hyperlinks with refused targets without a navigable href', async () => {
  const e = editor()
  const parsed = await parseDocx(await docxWithLink('javascript:parent.document.title=1'))
  e.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  expect(e.state.doc.textContent).toContain('Click me')
  // the model keeps the target for saving; no rendering makes it navigable
  expect(linkHrefs(e)).toEqual(['javascript:parent.document.title=1'])
  expect(e.getHTML()).not.toContain('href=')
  expect(e.view.dom.querySelector('a[href]')).toBeNull()
  expect(e.view.dom.querySelector('a.doc-link')?.textContent).toBe('Click me')
  const run = parsed.blocks.flatMap((b) => b.runs ?? []).find((r) => r.link)!
  const spec = JSON.stringify(runSpanSpecs(run))
  expect(spec).toContain('doc-link')
  expect(spec).not.toContain('javascript:')

  const safe = editor()
  safe.commands.setContent(
    blocksToPmDoc((await parseDocx(await docxWithLink('https://example.com/'))).blocks) as never,
  )
  expect(linkHrefs(safe)).toEqual(['https://example.com/'])
})

it('a link the allowlist refuses keeps its target on save and is not clickable', async () => {
  const targets = [
    '../relative/report.pdf',
    'file:///C:/Users/me/plan.docx',
    'file://///server/share/notes.docx',
    'www.example.com/page',
  ]
  for (const target of targets) {
    const parsed = await parseDocx(await docxWithLink(target))
    const e = editor()
    e.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
    expect(e.view.dom.querySelector('a[href]')).toBeNull()
    const link = e.view.dom.querySelector('a.doc-link')
    expect(link?.textContent).toBe('Click me')
    // a click on it neither navigates nor reaches a handler that follows a[href]
    expect(link?.closest('a[href]')).toBeNull()
    expect(e.getHTML()).not.toContain('href=')

    // edit the linked paragraph, then save: the hyperlink and its target survive
    let linkEnd = -1
    e.state.doc.descendants((n, pos) => {
      if (n.isText && n.marks.some((m) => m.type.name === 'link')) linkEnd = pos + n.nodeSize
    })
    e.chain().setTextSelection(linkEnd).insertContent(' edited').run()
    expect(e.state.doc.textContent).toContain('Click me edited')
    const plan = pmDocToSavePlan(e.getJSON() as PmNode, parsed.blocks)
    const saved = await saveDocx(parsed, plan.saveBlocks, {})
    const files = unzipSync(saved)
    const rels = strFromU8(files['word/_rels/document.xml.rels']!)
    const escaped = target.replace(/&/g, '&amp;')
    expect(rels).toContain(`Target="${escaped}"`)
    const rel = rels.split('<Relationship ').find((r) => r.includes(`Target="${escaped}"`))
    const relId = /Id="([^"]+)"/.exec(rel ?? '')?.[1]
    expect(relId).toBeDefined()
    expect(strFromU8(files['word/document.xml']!)).toContain(`<w:hyperlink r:id="${relId}"`)
    const reparsed = await parseDocx(saved)
    const hrefs = reparsed.blocks
      .flatMap((b) => b.runs ?? [])
      .flatMap((r) => (r.link ? [r.link.href] : []))
    expect(hrefs).toContain(target)
  }
})

it('removing a refused hyperlink stays removed after saving and reopening', async () => {
  for (const target of [
    'file:///report.pdf',
    '../report.pdf',
    'file://///server/report.pdf',
    'www.example.com/page',
  ]) {
    const parsed = await parseDocx(await docxWithLink(target))
    const e = editor()
    e.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
    const range = linkRangeAt(e.state, 2)
    expect(range?.href).toBe(target)
    expect(removeLink(e, range!)).toBe(true)
    expect(e.view.dom.querySelector('a.doc-link')).toBeNull()
    const plan = pmDocToSavePlan(e.getJSON() as PmNode, parsed.blocks)
    const saved = await saveDocx(parsed, plan.saveBlocks)
    const reopened = await parseDocx(saved)
    expect(reopened.blocks.flatMap((b) => b.runs ?? []).filter((r) => r.link)).toEqual([])
    expect(strFromU8(unzipSync(saved)['word/document.xml']!)).not.toContain('<w:hyperlink')
    expect(
      reopened.blocks
        .flatMap((b) => b.runs ?? [])
        .map((r) => r.text)
        .join(''),
    ).toContain('Click me')
  }
})

it('Docs rendered HTML carries only safe link targets', () => {
  const e = editor()
  e.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        content: [
          {
            type: 'text',
            text: 'bad',
            marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
          },
          { type: 'text', text: ' ' },
          {
            type: 'text',
            text: 'good',
            marks: [{ type: 'link', attrs: { href: 'https://example.com/' } }],
          },
        ],
      },
    ],
  })
  const html = e.getHTML()
  expect(html).not.toContain('href="javascript:')
  expect(html).toContain('href="https://example.com/"')
})

it('Docs paste never saves an unsafe hyperlink target or a pasted relationship id', async () => {
  const parsed = await parseDocx(await buildBlankDocx())
  const e = editor()
  e.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  e.commands.insertContent('seed')
  e.view.pasteHTML(
    '<p>a <a href="javascript:alert(document.domain)">js</a> <a href="file:///etc/passwd">f</a> <a href="https://x.example/" rid="rId1">r</a></p>',
  )
  const plan = pmDocToSavePlan(e.getJSON() as PmNode, parsed.blocks)
  const files = unzipSync(await saveDocx(parsed, plan.saveBlocks, {}))
  const rels = strFromU8(files['word/_rels/document.xml.rels']!)
  const doc = strFromU8(files['word/document.xml']!)
  expect(rels).not.toContain('javascript:')
  expect(rels).not.toContain('file:')
  expect(rels).toContain('Target="https://x.example/"')
  // the pasted rid never addresses an existing relationship
  const linkRel = /Id="(rId\d+)"[^>]*Target="https:\/\/x\.example\/"/.exec(rels)?.[1]
  expect(linkRel).toBeDefined()
  expect(linkRel).not.toBe('rId1')
  expect(doc).toContain(`r:id="${linkRel}"`)
})

it('the HTML export of an opened .docx carries only safe link targets, quoted', async () => {
  for (const target of [
    ...UNSAFE.map((t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')),
    'https://example.com/?a=&quot;b&quot;',
  ]) {
    const e = editor()
    e.commands.setContent(
      blocksToPmDoc((await parseDocx(await docxWithLink(target))).blocks) as never,
    )
    const html = serializeRangeToHtml(e, 0, e.state.doc.childCount)
    const dom = new DOMParser().parseFromString(html, 'text/html')
    const anchors = [...dom.querySelectorAll('a')]
    for (const a of anchors) {
      expect([...a.attributes].map((x) => x.name)).toEqual(['href'])
      expect(safeLinkHref(a.getAttribute('href'))).toBe(a.getAttribute('href'))
    }
    expect(dom.body.textContent).toContain('Click me')
  }
  // a bookmark link whose name would close the attribute stays one attribute
  const e = editor()
  e.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'jump',
            marks: [{ type: 'link', attrs: { href: '#x" onclick="alert(1)' } }],
          },
        ],
      },
    ],
  })
  const a = new DOMParser()
    .parseFromString(serializeRangeToHtml(e, 0, 1), 'text/html')
    .querySelector('a')
  expect(a?.getAttribute('onclick') ?? null).toBeNull()
})
