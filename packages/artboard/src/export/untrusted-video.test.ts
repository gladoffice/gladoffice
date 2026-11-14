// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The HyperFrames composition and the Remotion project of someone else's document carry no
// script, event handler, javascript: URL, remote load or code from the document's content
// (docs/spec/quality.md, Security: exports). The Remotion project is code by nature: the
// document's text and attributes may only ever be string literals in it.
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import ts from 'typescript'
import { createDocument, createImage, createShape, createText } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import type { ArtboardDocument } from '../types'

const EVIL = '<script>alert(1)</script><img src=x onerror=alert(2)>" onmouseover="alert(7)'
const CODE = '{alert(11)}</div>{process.exit(12)}<div>${alert(13)}`;alert(14);//'
const JS = 'javascript:alert(3)'
const REMOTE = 'https://evil.example/x.png'

function hostile(): ArtboardDocument {
  const d = createDocument({ width: 800, height: 600 })
  d.kind = 'video'
  d.name = `Title ${EVIL}`
  const page = d.pages[0]!
  page.advanceAfter = 2000
  page.name = `page ${EVIL} ${CODE}`
  page.elements = [
    createText({ text: `Hello ${EVIL} ${CODE}`, name: `name ${EVIL} ${CODE}`, link: { url: JS } }),
    createText({ text: 'font', fontFamily: `x');}@import url(${REMOTE});a{b:url(${REMOTE})` }),
    createText({ text: 'colour', color: `red;background-image:url(${REMOTE})` }),
    createImage({ src: REMOTE, name: `alt ${EVIL}` }),
    createImage({ src: JS }),
    createShape({ fill: `#fff;background:url(${REMOTE})`, link: { url: JS } }),
  ] as never
  return parseGladOfficeFile(serializeDoc(d))
}

function htmlLeaks(text: string): string[] {
  const found: string[] = []
  const dom = new DOMParser().parseFromString(text, 'text/html')
  for (const el of dom.querySelectorAll('*')) {
    for (const attr of el.attributes) {
      if (/^on/i.test(attr.name)) found.push(`handler ${attr.name} on <${el.localName}>`)
      if (/^(javascript|vbscript|data:text\/html)/i.test(attr.value.replace(/[\s\0]/g, '')))
        found.push(`${attr.name}=${attr.value.slice(0, 40)} on <${el.localName}>`)
      if (/evil\.example/i.test(attr.value)) found.push(`remote ${attr.name} on <${el.localName}>`)
    }
    if (el.localName === 'iframe' && el.hasAttribute('srcdoc')) found.push('iframe srcdoc')
    if (el.localName === 'script' && /alert\(|process\./.test(el.textContent ?? ''))
      found.push('script from content')
    if (el.localName === 'style' && /evil\.example|@import/i.test(el.textContent ?? ''))
      found.push('remote load in a stylesheet')
  }
  return found
}

/** calls and identifiers in a TS/JS source that come from the document, not from us */
function codeLeaks(source: string, name: string): string[] {
  const found: string[] = []
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(file)
      if (/^(alert|process\.exit|eval|Function)$/.test(callee)) found.push(`${name}: ${callee}()`)
    }
    if (ts.isJsxAttribute(node) && /^on/i.test(node.name.getText(file)))
      found.push(`${name}: handler ${node.name.getText(file)}`)
    if (ts.isStringLiteral(node) && /^\s*javascript:/i.test(node.text))
      found.push(`${name}: javascript: URL`)
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /evil\.example/.test(node.text)
    )
      found.push(`${name}: remote address`)
    ts.forEachChild(node, visit)
  }
  visit(file)
  if ((file as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics.length)
    found.push(`${name}: does not parse`)
  return found
}

describe('a video export of someone else’s document', () => {
  it('the HyperFrames composition carries no script, handler, javascript: URL or remote load from its content', async () => {
    const { exportHyperFrames } = await import('./hyperframes/index')
    const { blob } = await exportHyperFrames(hostile())
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const found: string[] = []
    for (const [name, data] of Object.entries(files)) {
      if (/\.html?$/.test(name))
        found.push(...htmlLeaks(strFromU8(data)).map((f) => `${name}: ${f}`))
      if (/\.css$/.test(name) && /evil\.example|@import/.test(strFromU8(data)))
        found.push(`${name}: remote load`)
    }
    expect([...new Set(found)]).toEqual([])
  })

  it('the Remotion project holds the document only as string literals', async () => {
    const { exportRemotion } = await import('./remotion/index')
    const { blob } = await exportRemotion(hostile())
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    const found: string[] = []
    for (const [name, data] of Object.entries(files)) {
      const text = strFromU8(data)
      if (/\.(tsx?|jsx?|mjs)$/.test(name)) found.push(...codeLeaks(text, name))
      if (/\.html?$/.test(name)) found.push(...htmlLeaks(text).map((f) => `${name}: ${f}`))
      if (/\.css$/.test(name) && /evil\.example|@import/.test(text))
        found.push(`${name}: remote load`)
    }
    expect([...new Set(found)]).toEqual([])
  })
})
