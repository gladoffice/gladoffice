// SPDX-License-Identifier: Apache-2.0
// The page modules of Word and Excel to PDF (docs/spec/conversions.md, Word and Excel to
// PDF): what office-page.mjs bundles and what the CLI serves the page. No browser needed.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadFontkit } from '@gladoffice/pdf-text/faces'
import { officeAssets } from '../src/exports/office'
import { scriptFaceRules } from '../src/office-script-faces'

interface PageFile {
  path?: string
  text?: string
  /** a worker module's sources (office-page.mjs) */
  inputs?: Record<string, unknown>
}

const here = join(import.meta.dirname, '..')
const fontsDir = join(
  createRequire(import.meta.url).resolve('@gladoffice/ui/fonts/Carlito-Regular.woff2'),
  '..',
)

let files: Map<string, PageFile>
let inputs: string[]

beforeAll(async () => {
  const { bundleOfficePages } = (await import(join(here, 'office-page.mjs'))) as {
    bundleOfficePages(): Promise<{
      files: Map<string, PageFile>
      metafile: { inputs: Record<string, unknown> }
    }>
  }
  const bundled = await bundleOfficePages()
  files = bundled.files
  inputs = Object.keys(bundled.metafile.inputs)
}, 300_000)

const bytesOf = (file: PageFile) =>
  file.text !== undefined ? Buffer.byteLength(file.text) : statSync(file.path!).size

describe('office page modules', () => {
  it('office pages are one ES module per editor importing shared chunks', () => {
    for (const kind of ['docs', 'sheets']) {
      const entry = files.get(`office-page-${kind}.js`)?.text
      expect(entry, kind).toBeDefined()
      const imported = [...entry!.matchAll(/from\s*"\.\/([\w.-]+)"/g)].map((m) => m[1]!)
      expect(imported.length, kind).toBeGreaterThan(0)
      for (const name of imported) expect(files.has(name), name).toBe(true)
    }
  })

  it("office pages leave out pdf.js, other languages' hyphenation, the Markdown worker and the .gladdoc and .gladsheet codecs", () => {
    // the CLI decodes a .gladdoc to docx and a .gladsheet to xlsx in Node; the page opens only
    // those. The common metadata's field checks (gladformat metadata.ts, metadata-op.ts,
    // metadata-op-check.ts) are no codec: the Docs Info tool reads them (docs/format/README.md,
    // Common metadata). Nor are its ids, which the image editor's layers have, with the hash
    // they are made from (ids.ts, text.ts), nor the volume curve that a score's sound has (curve.ts)
    expect(
      inputs.filter(
        (p) =>
          /(^|[\\/])(gladdoc|gladsheet|gladformat)[\\/]src[\\/]/.test(p) &&
          !/gladformat[\\/]src[\\/](metadata(-op(-check)?)?|ids|text|curve)\.ts$/.test(p),
      ),
    ).toEqual([])
    // pdf.js only as the stand-in that refuses (office-page.mjs)
    expect(inputs.filter((p) => /node_modules[\\/]pdfjs-dist/.test(p))).toEqual([])
    // nor text recognition's core and worker (the image editor's Recognise text)
    expect([...files.keys()].filter((name) => /tesseract|^worker\.min/.test(name))).toEqual([])
    expect(inputs.filter((p) => /markdown-docx[\\/]src[\\/]markup-worker/.test(p))).toEqual([])
    // Univer's patterns are lib/es/<lang>-<hash>.js beside its index.js; English stays
    expect(
      inputs.filter((p) =>
        /@univerjs[\\/]engine-render[\\/]lib[\\/]es[\\/](?!index\.js|en-)/.test(p),
      ),
    ).toEqual([])
    expect([...files.keys()].filter((name) => /pdf\.worker|markup-worker/.test(name))).toEqual([])
    // nor the SVG samples' names in other languages (svg/samples.ts imports one file each)
    expect(inputs.filter((p) => /samples[\\/]translations[\\/]/.test(p))).toEqual([])
  })

  it('the Sheets engine worker on the office page is the engine without its save tasks', () => {
    const worker = [...files.entries()].find(([name]) => /engine\.worker\.js$/.test(name))
    expect(worker, 'the Sheets engine worker').toBeDefined()
    const sources = Object.keys(worker![1].inputs ?? {})
    expect(sources.some((p) => /xlsx-wasm[\\/]src[\\/]host\.ts$/.test(p))).toBe(true)
    // the CSV open, the save plan and the repair are never run by the export; only the hash
    // and the part-name repair the opening asks for are left (office-page.mjs); that part-name
    // repair reads relationships with ooxml-repair's OPC reader (opc.ts, xml.ts), never the repair
    expect(
      sources.filter((p) =>
        /engine-tasks\.ts|save-plan|archive-source|ooxml-repair[\\/]src[\\/](?!opc\.ts$|xml\.ts$)|csv-import|json-table|gateway[\\/]xlsx-gateway\.ts$/.test(
          p,
        ),
      ),
    ).toEqual([])
    expect(sources.some((p) => /platform[\\/]src[\\/]content-digest\.ts$/.test(p))).toBe(true)
    expect(sources.some((p) => /sheets[\\/]src[\\/]web[\\/]part-case-task\.ts$/.test(p))).toBe(true)
  })

  it('office pages parse the document without a worker', () => {
    expect([...files.keys()].filter((name) => name.includes('parse-worker'))).toEqual([])
    expect(inputs.filter((p) => /docs[\\/]src[\\/]renderer[\\/]parse-worker/.test(p))).toEqual([])
  })

  it('office pages leave out the Docs .docx save worker and save serialization', () => {
    // the page never saves a .docx; a build asked for runs on the page (office-page.mjs)
    expect([...files.keys()].filter((name) => /docx-build\.worker/.test(name))).toEqual([])
    expect(inputs.filter((p) => /docs[\\/]src[\\/]renderer[\\/]doc-bytes\.ts$/.test(p))).toEqual([])
  })

  it('office pages leave out the image editor, the cut-out dialog and the library searches', () => {
    // opened by a person's click or an agent's call, and the page has neither (office-page.mjs);
    // nor speech to text (Home › Dictate);
    // folder.ts only names the models' files and which of them the build ships
    expect(
      inputs.filter((p) =>
        /[\\/](image-editor|cutout)[\\/]src[\\/](?!(index|folder)\.ts$)/.test(p),
      ),
    ).toEqual([])
    expect(inputs.filter((p) => /(^|[\\/])(tts-ui|stt)[\\/]src/.test(p))).toEqual([])
    expect(inputs.filter((p) => /apps[\\/]svg[\\/]|picture-library/.test(p))).toEqual([])
    expect([...files.keys()].filter((name) => /\.webp$|cutout|image-editor/.test(name))).toEqual([])
  })

  it('office pages ship each metric-compatible face once, as WOFF2', () => {
    const names = [...files.keys()]
    expect(names.filter((name) => name.endsWith('.ttf'))).toEqual([])
    for (const face of [
      'Carlito-Regular',
      'Carlito-BoldItalic',
      'LiberationSans-Bold',
      'LiberationSerif-Italic',
      'LiberationMono-Regular',
      'Caladea-Regular',
    ])
      expect(names, face).toContain(`${face}.woff2`)
  })

  it("office pages' stylesheets load the faces the page ships from the CLI", () => {
    // a face the page could not load laid the text out in the system's sans while the
    // page picture drew Carlito: fills and borders sat a line above their text
    const scripts = [...files.values()].map((file) => file.text ?? '').join('\n')
    const urls = [...scripts.matchAll(/url\(\\?["']?([^)"'\\\s]+\.(?:woff2|ttf))\b/g)].map(
      (match) => match[1]!,
    )
    const shipped = urls.filter((url) => files.has(url.split('/').pop()!))
    expect(shipped).toContain('/asset/Carlito-Regular.woff2')
    expect(shipped).toContain('/asset/LiberationSerif-BoldItalic.woff2')
    expect(shipped.filter((url) => !url.startsWith('/asset/'))).toEqual([])
  })

  it('office pages load the glyphless face that sizes CJK lines', () => {
    // without it every line was as high as another face made it, and the columns of a
    // vertical page moved when the load failed after they were measured
    const scripts = [...files.values()].map((file) => file.text ?? '').join('\n')
    expect(files.has('GladOfficePUABlank.woff2')).toBe(true)
    expect(scripts).toContain('/asset/GladOfficePUABlank.woff2')
    expect(scripts).not.toContain('./GladOfficePUABlank.woff2')
  })

  it("office pages' CJK and Arabic fallbacks lay out in the GladOffice fonts", () => {
    // the bundled script subsets are megabytes the pages do not carry: a <style> could not
    // load them and the editor laid CJK and Arabic out in the system's fonts
    const scripts = [...files.values()].map((file) => file.text ?? '').join('\n')
    expect(scripts).not.toMatch(/(CJKsc|Arabic)-Regular-subset\.woff2/)
    // besides the metric faces some of these families borrow superscript digits from
    const rules = (family: string) =>
      [...scripts.matchAll(/@font-face\{[^}]*\}/g)]
        .map((match) => match[0])
        .filter((rule) => new RegExp(`font-family:\\\\?"?${family}\\\\?"?[;}]`).test(rule))
        .filter((rule) => !rule.includes('/asset/'))
    for (const [family, slug] of [
      ['Noto Sans CJK GO', 'notosanssc'],
      ['Noto Sans CJK SC', 'notosanssc'],
      ['Noto Serif CJK SC', 'notoserifsc'],
      ['Noto Sans Arabic', 'notosansarabic'],
      ['Noto Naskh Arabic', 'notonaskharabic'],
    ] as const) {
      const own = rules(family)
      expect(own.length, family).toBeGreaterThan(0)
      for (const rule of own)
        expect(rule, family).toMatch(new RegExp(`url\\(\\\\?"?/fonts/${slug}/faces\\.json`))
    }
  })

  it('the page draws a face list in a rule per slice, inside the rule’s own range', () => {
    const list = {
      ranges: ['U+0000-00FF, U+2018-201D', 'U+4E00-9FFF'],
      faces: [
        { weight: [100, 900] as [number, number], file: 'latin.woff2', sha256: '', r: 0 },
        { weight: [100, 900] as [number, number], file: 'han.woff2', sha256: '', r: 1 },
        { weight: [100, 900] as [number, number], italic: true, file: 'i.woff2', sha256: '', r: 1 },
      ],
    }
    const rule = (range: string) =>
      `@font-face { font-family: "Noto Sans CJK GO"; src: url("/fonts/notosanssc/faces.json") format("woff2");${range} font-weight: normal; }`
    // the CJK-only view: no slice draws Latin quotes in it
    expect(
      scriptFaceRules(rule(' unicode-range: U+2E80-303F, U+4E00-9FFF;'), 'notosanssc', list),
    ).toEqual([
      '@font-face { font-family: "Noto Sans CJK GO"; src: url("/fonts/notosanssc/han.woff2") format("woff2"); font-weight: normal; unicode-range: U+4e00-9fff; }',
    ])
    expect(scriptFaceRules(rule(''), 'notosanssc', list)).toHaveLength(2)
  })

  it('a TrueType face the PDF asks for is unpacked from its WOFF2', async () => {
    const asset = await officeAssets((name) => {
      const path = join(fontsDir, name)
      return name.endsWith('.woff2') && existsSync(path) ? readFileSync(path) : undefined
    })
    const fontkit = await loadFontkit()
    for (const face of ['Carlito-Bold', 'LiberationMono-Italic', 'Caladea-Regular']) {
      const sfnt = asset(`${face}.ttf`)
      expect(sfnt, face).toBeDefined()
      expect(new DataView(sfnt!.buffer, sfnt!.byteOffset).getUint32(0), face).toBe(0x00010000)
      const unpacked = fontkit.create(Buffer.from(sfnt!)) as unknown as {
        numGlyphs: number
        postscriptName: string
      }
      const shipped = fontkit.create(readFileSync(join(fontsDir, `${face}.ttf`))) as unknown as {
        numGlyphs: number
        postscriptName: string
      }
      expect(unpacked.numGlyphs, face).toBe(shipped.numGlyphs)
      expect(unpacked.postscriptName, face).toBe(shipped.postscriptName)
      // the same bytes on the next ask
      expect(asset(`${face}.ttf`), face).toBe(sfnt)
    }
    expect(asset('Missing.ttf')).toBeUndefined()
  })

  it('office pages stay within 22.5 MB', () => {
    // the files dist/ already ships beside the bundle are not copied (build.mjs)
    // 21.5 MB since 2026-11-25 (owner decision): +13 KB from Document properties Info (doc-info
    // read/write), which the page may need for PDF metadata; stubbing risks silently dropping
    // Info; npm download size impact negligible. 22.1 MB since 2026-12-06 (owner decision): the
    // md/html/txt → pdf layout page, ~570 KB (measured 21,652,438 B). 22.5 MB since 2026-12-15
    // (owner decision 2026-12-15: brush engine batches 1–3 for agent/CLI parity, +0.36 MB).
    // Further growth must first find savings, not another raise.
    const shared = new Set(['gladoffice_xlsx_wasm_bg.wasm', 'pdfium.wasm', 'harfbuzz-subset.wasm'])
    let total = 0
    for (const [name, file] of files) if (!shared.has(name)) total += bytesOf(file)
    expect(total).toBeLessThan(22_500_000)
  })
})
