// SPDX-License-Identifier: Apache-2.0
// The office-format converter (packages/office-convert, tools/lo-wasm): runs only on a build
// made with GLADOFFICE_CONVERT_DIR (the LibreOffice modules are hundreds of MB, built locally).
// Each module's frame is driven as the app's runner drives it: one frame per module, its
// LibreOffice converting file after file, and the results keep the files' content (a deck
// there and back, a workbook's cells).
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { createServer, type AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { FILTERS, type WritableFormat } from '@gladoffice/office-convert'
import { converterManifest, repoRoot } from './helpers'

test.setTimeout(300_000)

/**
 * Converts a file (a fixture's path, or bytes) to `to` in the module's frame, opening the
 * frame on the module's first file and reusing it after.
 */
async function convertIn(
  page: Page,
  dir: string,
  file: string | Uint8Array,
  to: WritableFormat,
  filter = FILTERS[to],
) {
  const input = typeof file === 'string' ? await readFile(resolve(repoRoot, file)) : file
  // files cross into the page as base64: arrays of numbers run Firefox out of memory
  const out = await page.evaluate(
    async ({ dir, base64, to, filter }) => {
      type Frame = { frame: HTMLIFrameElement; ready: Promise<void> }
      const frames = ((window as unknown as { converters?: Record<string, Frame> }).converters ??=
        {})
      if (!frames[dir]) {
        const frame = document.createElement('iframe')
        frame.hidden = true
        frame.src = `${dir}runner.html`
        const ready = new Promise<void>((done) => {
          const onReady = (event: MessageEvent) => {
            if (event.source !== frame.contentWindow || event.data.type !== 'ready') return
            removeEventListener('message', onReady)
            done()
          }
          addEventListener('message', onReady)
        })
        document.body.append(frame)
        frames[dir] = { frame, ready }
      }
      const { frame, ready } = frames[dir]
      await ready
      const id = crypto.randomUUID()
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      let onMessage!: (event: MessageEvent) => void
      const result = new Promise<string>((done, fail) => {
        onMessage = (event) => {
          if (event.source !== frame.contentWindow || event.data.id !== id) return
          if (event.data.type === 'done') {
            let text = ''
            const out: Uint8Array = event.data.bytes
            for (let i = 0; i < out.length; i += 0x8000)
              text += String.fromCharCode(...out.subarray(i, i + 0x8000))
            done(btoa(text))
          } else if (event.data.type === 'error') fail(new Error(event.data.message))
        }
        addEventListener('message', onMessage)
      })
      frame.contentWindow!.postMessage({ type: 'job', id, bytes, to, filter }, location.origin)
      return result.finally(() => removeEventListener('message', onMessage))
    },
    { dir, base64: Buffer.from(input).toString('base64'), to, filter },
  )
  return new Uint8Array(Buffer.from(out, 'base64'))
}

/** A zip's part as text. */
const part = (zip: Uint8Array, name: string) => strFromU8(unzipSync(zip)[name]!)

const ZIP = [0x50, 0x4b, 0x03, 0x04]
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

test('one LibreOffice converts file after file', async ({ page }) => {
  await page.goto('/')
  const manifest = await converterManifest(page)
  test.skip(!manifest, 'built without GLADOFFICE_CONVERT_DIR')
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
  const { writer, impress, calc } = manifest!.modules

  // The real C++ entry reports an export failure, closes its document, and clears
  // the error before the next job on this same port.
  await expect(
    convertIn(page, writer!, 'fixtures/generated/simple.docx', 'doc', 'GladOffice invalid filter'),
  ).rejects.toThrow()
  const doc = await convertIn(page, writer!, 'fixtures/generated/simple.docx', 'doc')
  expect([...doc.slice(0, 8)]).toEqual(OLE)
  // more files than Firefox held fresh LibreOffices for (it kept each one's memory)
  for (let i = 0; i < 5; i++) {
    const odt = await convertIn(page, writer!, 'fixtures/generated/simple.docx', 'odt')
    expect([...odt.slice(0, 4)]).toEqual(ZIP)
  }
  // and back: a converted file converts again
  const docx = await convertIn(page, writer!, doc, 'docx')
  expect(part(docx, 'word/document.xml')).toContain('<w:t')

  if (impress) {
    // a deck there and back: its one slide and its title come back
    const ppt = await convertIn(page, impress, 'fixtures/generated/chart-deck.pptx', 'ppt')
    expect([...ppt.slice(0, 8)]).toEqual(OLE)
    const pptx = await convertIn(page, impress, ppt, 'pptx')
    const slides = Object.keys(unzipSync(pptx)).filter((n) =>
      /^ppt\/slides\/slide\d+\.xml$/.test(n),
    )
    expect(slides).toHaveLength(1)
    expect(part(pptx, slides[0]!)).toContain('Quarterly numbers')
  }
  if (calc) {
    const ods = await convertIn(page, calc, 'fixtures/generated/legacy-workbook.xls', 'ods')
    expect([...ods.slice(0, 4)]).toEqual(ZIP)
    const content = part(ods, 'content.xml')
    expect(content).toContain('<text:p>Old</text:p>')
    expect(content).toContain('<text:p>10</text:p>')
  }
  // one frame per module, however many files
  expect(await page.locator('iframe[src$="runner.html"]').count()).toBe(
    [writer, impress, calc].filter(Boolean).length,
  )
})

/** A flat OpenDocument file of that kind, its body as given. */
const flatDocument = (kind: 'text' | 'spreadsheet', body: string, scripts = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:script="urn:oasis:names:tc:opendocument:xmlns:script:1.0" xmlns:ooo="http://openoffice.org/2004/office" xmlns:dom="http://www.w3.org/2001/xml-events" office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.${kind}">${scripts}<office:body><office:${kind}>${body}</office:${kind}></office:body></office:document>`

const linkedPicture = (url: string, anchor = '') =>
  `<draw:frame ${anchor} svg:width="3cm" svg:height="3cm"><draw:image xlink:href="${url}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame>`

/** A text with a linked section, a linked picture and a Basic macro run on load. */
const linkingText = (origin: string) =>
  flatDocument(
    'text',
    `<text:section text:name="Linked"><text:section-source xlink:href="${origin}/section.txt" text:filter-name="Text"/><text:p>Cached section</text:p></text:section><text:p>${linkedPicture(`${origin}/picture.png`, 'text:anchor-type="as-char"')}</text:p>`,
    `<office:scripts><office:script script:language="ooo:Basic"><ooo:libraries><ooo:library-embedded ooo:name="Standard"><ooo:module ooo:name="Module1"><ooo:source-code>Sub Main
Open "/tmp/macro-ran" For Output As #1
Print #1, "ran"
Close #1
End Sub</ooo:source-code></ooo:module></ooo:library-embedded></ooo:libraries></office:script><office:event-listeners><script:event-listener script:language="ooo:script" script:event-name="dom:load" xlink:href="vnd.sun.star.script:Standard.Module1.Main?language=Basic&amp;location=document"/></office:event-listeners></office:scripts>`,
  )

/** A workbook with a linked picture, which Calc loads without asking about the referer. */
const linkingWorkbook = (origin: string) =>
  flatDocument(
    'spreadsheet',
    `<table:table table:name="Sheet1"><table:table-row><table:table-cell><text:p>Hello</text:p>${linkedPicture(`${origin}/picture.png`)}</table:table-cell></table:table-row></table:table>`,
  )

/**
 * Writer updates a document's links by itself: the setting, which it follows for a file from
 * anywhere only at the lowest macro security level.
 */
const LINKS_FOLLOWED = `<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>2</value></prop></item>
`

type ConverterWindow = {
  FS: {
    readFile(path: string, options: { encoding: 'utf8' }): string
    analyzePath(path: string): { exists: boolean }
  }
  /** the addresses of the frame's sockets, and those the policy refused */
  seen: { sockets: string[]; refused: string[] }
}

test.describe('security settings', () => {
  // the test answers runner.js itself, which a service worker would hide from it
  test.use({ serviceWorkers: 'block' })

  test('LibreOffice reads the security settings the converter writes, and a document reaches no address', async ({
    page,
    request,
  }) => {
    const manifest = await converterManifest(request)
    test.skip(!manifest, 'built without GLADOFFICE_CONVERT_DIR')
    const { writer, calc } = manifest!.modules
    let connections = 0
    const outside = createServer((socket) => {
      connections++
      socket.destroy()
    })
    await new Promise<void>((done) => outside.listen(0, '127.0.0.1', done))
    const { port } = outside.address() as AddressInfo
    const origin = `http://127.0.0.1:${port}`
    const address = `ws://127.0.0.1:${port}/`
    // where the settings send every request (port 9, discard)
    const nowhere = 'ws://127.0.0.1:9/'

    // LibreOffice's sockets are the frame's WebSockets (Emscripten)
    await page.addInitScript(() => {
      const seen: ConverterWindow['seen'] = { sockets: [], refused: [] }
      Object.assign(window, { seen })
      window.WebSocket = new Proxy(WebSocket, {
        construct(target, args: [string]) {
          seen.sockets.push(args[0])
          return new target(...args)
        },
      })
      addEventListener('securitypolicyviolation', (event) => {
        if (event.effectiveDirective === 'connect-src') seen.refused.push(event.blockedURI)
      })
    })

    /** Converts in a fresh LibreOffice: the output, and its frame's sockets and files. */
    const convertFresh = async (dir: string, document: string, to: WritableFormat) => {
      await page.goto('/')
      const output = await convertIn(page, dir, Buffer.from(document), to)
      const frame = page.frames().find((one) => one.url().endsWith('runner.html'))!
      const inFrame = <T>(read: (window: ConverterWindow) => T) =>
        frame.evaluate(`(${read.toString()})(window)`) as Promise<T>
      return {
        output,
        seen: () => inFrame((window) => window.seen),
        macroRan: () => inFrame((window) => window.FS.analyzePath('/tmp/macro-ran').exists),
        settings: () =>
          inFrame((window) =>
            window.FS.readFile('/instdir/user/registrymodifications.xcu', { encoding: 'utf8' }),
          ),
      }
    }
    const items = (settings: string) => settings.match(/<item .*<\/item>/g) ?? []

    try {
      const script = await (await request.get(`/${writer}runner.js`)).text()
      const written = items(script)
      expect(written).not.toEqual([])
      const text = await convertFresh(writer!, linkingText(origin), 'docx')
      // LibreOffice writes its settings again from those it holds, with its own beside them
      await expect.poll(text.settings).toContain('ooSetupInstCompleted')
      expect(items(await text.settings())).toEqual(expect.arrayContaining(written))
      expect(part(text.output, 'word/document.xml')).toContain('Cached section')
      expect(await text.macroRan()).toBe(false)
      // never tried: not one attempt for the policy to refuse
      expect(await text.seen()).toEqual({ sockets: [], refused: [] })

      // a picture LibreOffice asks for all the same goes nowhere; the policy's refusal is not
      // asked for, as WebKit turns port 9 away before it looks at the policy
      const workbook = await convertFresh(calc!, linkingWorkbook(origin), 'xlsx')
      await expect
        .poll(async () => [...new Set((await workbook.seen()).sockets)])
        .toEqual([nowhere])

      // The control: the same text without our settings, and one LibreOffice does not know.
      // It follows the links, so it was the settings that stopped it; the policy refuses it.
      const unknown = written[0]!.replace(/oor:name="\w+"/, 'oor:name="NoSuchSetting"')
      await page.route('**/convert/*/runner.js', async (route) => {
        const response = await route.fetch()
        const body = (await response.text())
          .replace(/<item [\s\S]*<\/item>/, unknown)
          .replace('</oor:items>', `${LINKS_FOLLOWED}</oor:items>`)
        await route.fulfill({ response, body })
      })
      const open = await convertFresh(writer!, linkingText(origin), 'docx')
      await expect.poll(open.settings).toContain('ooSetupInstCompleted')
      expect(await open.settings()).not.toContain('NoSuchSetting')
      expect(part(open.output, 'word/document.xml')).not.toContain('Cached section')
      await expect.poll(async () => (await open.seen()).sockets).toContain(address)
      await expect.poll(async () => (await open.seen()).refused).not.toEqual([])
      expect(connections).toBe(0)
    } finally {
      await new Promise((done) => outside.close(done))
    }
  })
})

// Opt-in comparison against a previous release. Both packages convert the same real
// files in Chromium; compare document parts, excluding only volatile export metadata.
const fidelityCases: Array<{
  module: string
  source: string
  formats: WritableFormat[]
  target: WritableFormat
}> = [
  {
    module: 'writer',
    source: 'fixtures/generated/kitchen-sink.docx',
    formats: ['doc', 'odt', 'rtf'],
    target: 'docx',
  },
  {
    module: 'impress',
    source: 'fixtures/generated/chart-deck.pptx',
    formats: ['ppt', 'odp'],
    target: 'pptx',
  },
  {
    module: 'calc',
    source: 'fixtures/generated/styled-workbook.xls',
    formats: ['ods', 'xls'],
    target: 'xlsx',
  },
]
for (const { module, source, formats, target } of fidelityCases)
  test.describe(module, () => {
    test.use({ serviceWorkers: 'block' })
    test('the smaller converter preserves the previous release document content', async ({
      page,
    }) => {
      const baseline = process.env.GLADOFFICE_TEST_CONVERT_BASELINE
      test.skip(!baseline, 'set GLADOFFICE_TEST_CONVERT_BASELINE to the previous convert folder')
      await page.route('**/converter-baseline/**', async (route) => {
        const relative = new URL(route.request().url()).pathname.split('/converter-baseline/')[1]!
        await route.fulfill({
          path: resolve(baseline!, relative),
          headers: { 'Cross-Origin-Embedder-Policy': 'require-corp' },
        })
      })
      await page.goto('/')
      const current = await page.evaluate(async () => (await fetch('convert/manifest.json')).json())
      const previous = JSON.parse(await readFile(resolve(baseline!, 'manifest.json'), 'utf8'))
      const oldDir = previous.modules[module].replace(/^convert\//, '/converter-baseline/')
      const newDir = current.modules[module]
      for (const format of formats) {
        const oldExport = await convertIn(page, oldDir, source, format)
        const newExport = await convertIn(page, newDir, source, format)
        const oldParts = unzipSync(await convertIn(page, oldDir, oldExport, target))
        const newParts = unzipSync(await convertIn(page, newDir, newExport, target))
        // Export timestamps and chart axis identifiers vary between identical runs.
        // Canonicalize the identifiers consistently, preserving every cross-axis link.
        const contentParts = (parts: Record<string, Uint8Array>) => Object.keys(parts).sort()
        const comparable = (name: string, bytes: Uint8Array) => {
          if (name === 'docProps/core.xml')
            return Buffer.from(
              strFromU8(bytes).replace(
                /<(dcterms:created|dcterms:modified)([^>]*)>[^<]*<\/\1>/g,
                '<$1$2/>',
              ),
            )
          if (/^(ppt|xl)\/charts\/chart\d+\.xml$/.test(name)) {
            const ids = new Map<string, number>()
            return Buffer.from(
              strFromU8(bytes).replace(
                /(<c:(?:axId|crossAx) val=")([0-9]+)(")/g,
                (_, before, id: string, after) => {
                  if (!ids.has(id)) ids.set(id, ids.size)
                  return before + ids.get(id) + after
                },
              ),
            )
          }
          return Buffer.from(bytes)
        }
        expect(contentParts(newParts), `${module} via ${format}: parts`).toEqual(
          contentParts(oldParts),
        )
        for (const name of contentParts(oldParts)) {
          if (!comparable(name, newParts[name]!).equals(comparable(name, oldParts[name]!))) {
            await test.info().attach(`previous-${format}-${name.replaceAll('/', '-')}`, {
              body: Buffer.from(oldParts[name]!),
              contentType: 'application/octet-stream',
            })
            await test.info().attach(`current-${format}-${name.replaceAll('/', '-')}`, {
              body: Buffer.from(newParts[name]!),
              contentType: 'application/octet-stream',
            })
          }
          expect(
            comparable(name, newParts[name]!).equals(comparable(name, oldParts[name]!)),
            `${module} via ${format}: ${name}`,
          ).toBe(true)
        }
      }
    })
  })
