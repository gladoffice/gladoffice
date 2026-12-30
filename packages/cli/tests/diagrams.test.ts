// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { browserCandidates, diagramSession, findBrowser } from '../src/formats/diagrams'
import { markdownToDocx } from '../src/formats/markdown'
import type { Warning } from '../src/result'
import { run, tempDir } from './helpers'

const MARKDOWN =
  '# Flow\n\n```mermaid\ngraph TD; Start-->Finish\n```\n\n' +
  "```wavedrom\n{ signal: [{ name: 'clk', wave: 'p...' }] }\n```\n"

const documentXml = async (bytes: Uint8Array) =>
  (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')

describe('pictures in md → docx', () => {
  it("finds a file named in a Mac's Unicode form and names every picture left out", async () => {
    const dir = tempDir()
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    )
    writeFileSync(join(dir, `${'Übersicht'.normalize('NFD')}.png`), png)
    writeFileSync(join(dir, `${'Größe é'.normalize('NFC')}.png`), png)
    const md = join(dir, 'a.md')
    const [first, second] = ['Übersicht'.normalize('NFC'), encodeURI('Größe é'.normalize('NFD'))]
    writeFileSync(md, `![a](${first}.png)\n\n![b](${second}.png)\n\n![c](gone.png)\n`)
    const r = await run(['convert', md, '--to', 'docx', '--json'])
    expect(r.json().warnings).toEqual([
      expect.objectContaining({
        code: 'pictures_dropped',
        message: expect.stringMatching(/^1 picture.*gone\.png$/),
      }),
    ])
    const zip = await JSZip.loadAsync(readFileSync(join(dir, 'a.docx')))
    expect(
      (await zip.file('word/document.xml')!.async('string')).match(/<w:drawing>/g),
    ).toHaveLength(2)
  })
})

describe('diagrams in md → docx', () => {
  it('CHROME_PATH comes first among the browsers looked for', () => {
    expect(browserCandidates({ CHROME_PATH: '/opt/chrome' }, 'linux')[0]).toBe('/opt/chrome')
    expect(browserCandidates({}, 'darwin')[0]).toContain('Google Chrome.app')
    expect(browserCandidates({ PROGRAMFILES: 'C:\\Program Files' }, 'win32')).toContain(
      join('C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    )
  })

  it('a CHROME_PATH that is not there is named, once', () => {
    const said = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    for (let i = 0; i < 2; i++) findBrowser({ CHROME_PATH: '/no/such/chrome' })
    const texts = said.mock.calls.map(([text]) => String(text))
    said.mockRestore()
    expect(texts).toEqual([expect.stringContaining('CHROME_PATH /no/such/chrome')])
  })

  it('diagrams stay code with a warning when no browser is found', async () => {
    const warnings: Warning[] = []
    const session = diagramSession(() => null)
    const xml = await documentXml(
      await markdownToDocx(MARKDOWN, undefined, (w) => warnings.push(w), session),
    )
    expect(xml).not.toContain('<w:drawing>')
    expect(xml).toContain('graph TD; Start--&gt;Finish')
    expect(warnings).toEqual([
      expect.objectContaining({
        code: 'diagrams_kept_as_code',
        message: expect.stringContaining('none was found'),
      }),
    ])
  })

  it('a document without diagrams never starts a browser', async () => {
    let launched = false
    const session = diagramSession(
      () => '/bin/browser',
      async () => {
        launched = true
        throw new Error('unexpected')
      },
    )
    await markdownToDocx('# Plain\n\n```js\nx()\n```\n', undefined, undefined, session)
    expect(launched).toBe(false)
  })

  it.skipIf(!findBrowser())(
    'gladoffice convert md→docx draws diagrams in a local Chrome as SVG with a PNG fallback',
    async () => {
      const dir = tempDir()
      const md = join(dir, 'flow.md')
      writeFileSync(md, MARKDOWN + '\n```mermaid\nnot a diagram ((\n```\n')
      const r = await run(['convert', md, '--to', 'docx', '--json'])
      expect(r.code).toBe(0)
      const result = r.json()
      // the fence Mermaid cannot parse stays code and is reported
      expect(result.warnings).toEqual([
        expect.objectContaining({
          code: 'diagrams_kept_as_code',
          message: expect.stringContaining('1 of 3'),
        }),
      ])
      const zip = await JSZip.loadAsync(readFileSync(join(dir, 'flow.docx')))
      const xml = await zip.file('word/document.xml')!.async('string')
      expect(xml.match(/<asvg:svgBlip /g)).toHaveLength(2)
      expect(xml).toContain('not a diagram ((')
      const media = Object.keys(zip.files).filter((path) => path.startsWith('word/media/'))
      expect(media.filter((path) => path.endsWith('.png'))).toHaveLength(2)
      const svgs = media.filter((path) => path.endsWith('.svg'))
      const drawings = await Promise.all(svgs.map((path) => zip.file(path)!.async('string')))
      expect(drawings.join('')).toContain('Finish')
    },
    120_000,
  )
})
