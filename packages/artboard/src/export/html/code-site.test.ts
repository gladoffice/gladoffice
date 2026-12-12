// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/code-layer.md, 7, Websites: code elements in the HTML export
import { beforeEach, describe, expect, it } from 'vitest'
import type { ArtboardDocument, CodeElement } from '../../types'
import { createDocument, createText } from '../../utils/factory'
import { codeSrc } from '../../code/model'
import { trustScript } from '../../code/trust.svelte'
import { exportHtmlFiles } from './bundle'

const EVIL = '</script><script>alert(1)</script>"><img src=x onerror=alert(2)>'

const code = (id: string, script: string): CodeElement => ({
  id,
  type: 'code',
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  rotation: 0,
  opacity: 1,
  src: codeSrc(script),
  runtime: 'canvas2d',
  seek: true,
  posterTime: 2,
})

function site(...pages: CodeElement[][]): ArtboardDocument {
  const d = createDocument({ width: 1200, height: 800 })
  d.kind = 'site'
  d.pages = pages.map((els, i) => ({
    ...d.pages[0]!,
    id: `p${i}`,
    name: `Page ${i + 1}`,
    elements: [...els, createText({ text: `Page ${i + 1}` })],
  }))
  return d
}

const pagesOf = async (doc: ArtboardDocument) =>
  [...(await exportHtmlFiles(doc, 'site')).entries()]
    .filter(([name, v]) => name.endsWith('.html') && typeof v === 'string')
    .map(([, v]) => v as string)

const RUNTIME = 'gladofficeCodeSite.runSiteCode('

beforeEach(() => localStorage.clear())

describe('code elements in the HTML export', () => {
  it('a trusted code element runs in the export and an untrusted one stays its poster', async () => {
    const mine = `glad.render = () => {} // ${EVIL}`
    await trustScript(codeSrc(mine))
    const [html] = await pagesOf(site([code('mine', mine), code('theirs', 'glad.render = 1')]))
    const page = new DOMParser().parseFromString(html!, 'text/html')
    const run = page.querySelector('[data-el-id="mine"]')!.getAttribute('data-code-run')!
    expect(JSON.parse(run)).toMatchObject({
      init: { script: mine, runtime: 'canvas2d', width: 400, height: 300 },
      posterTime: 2,
    })
    expect(page.querySelector('[data-el-id="theirs"]')!.hasAttribute('data-code-run')).toBe(false)
  })

  it('the runtime is carried only by pages with running code', async () => {
    const mine = 'glad.render = () => {}'
    await trustScript(codeSrc(mine))
    const pages = await pagesOf(site([code('mine', mine)], []))
    expect(pages.map((p) => p.split(RUNTIME).length - 1)).toEqual([1, 0])
    // nothing trusted: no runtime anywhere
    localStorage.clear()
    expect((await pagesOf(site([code('mine', mine)]))).join('')).not.toContain(RUNTIME)
  })

  it('the script is an attribute value, never markup', async () => {
    const mine = `glad.render = () => {} // ${EVIL}`
    await trustScript(codeSrc(mine))
    const [html] = await pagesOf(site([code('mine', mine)]))
    const page = new DOMParser().parseFromString(html!, 'text/html')
    expect(page.querySelectorAll('img[src="x"]')).toHaveLength(0)
    // our runtime's script, and no script of the author's
    const scripts = [...page.scripts].map((s) => s.textContent ?? '')
    expect(scripts.some((s) => s.includes(RUNTIME))).toBe(true)
    expect(scripts.some((s) => s.includes('alert('))).toBe(false)
    const run = page.querySelector('[data-el-id="mine"]')!.getAttribute('data-code-run')!
    expect((JSON.parse(run) as { init: { script: string } }).init.script).toBe(mine)
  })
})
