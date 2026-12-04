// SPDX-License-Identifier: Apache-2.0
// The drawing's Info: the common metadata in the model (glad-svg 1.1) and as Dublin Core in
// the markup (docs/spec/svg-editor.md, File format, Info).
import type { Metadata } from '@gladoffice/gladformat/metadata'
import { describe, expect, it } from 'vitest'
import { createDefaultProject, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { exportAnimatedSvg } from './animated-svg-export'
import { deserializeProject } from './project-file'
import { exportStaticSvg } from './svg-export'
import { readSvgFile, serializeSvgFile } from './svg-file'
import { optimizedSvg } from './svg-optimize'
import { DEFAULT_OPTIMIZE_OPTIONS } from './svg-optimize-options'

const INFO: Metadata = {
  title: 'Fox & <Hound>',
  description: 'A line\nand another',
  keywords: ['fox', 'red, orange'],
  authors: [{ name: 'Jane Doe' }, { name: 'Li Wei', role: 'illustrator' }],
  license: 'CC-BY-4.0',
  source: 'https://example.com/fox',
  language: ['en', 'zh-Hans'],
}

const drawing = (info?: Metadata): Project => {
  const box = createRect({ id: 'box', name: 'Box', width: 40, height: 20 })
  return { ...createDefaultProject(), nodes: { box }, rootIds: ['box'], ...(info ? { info } : {}) }
}

const modelJson = (text: string) =>
  JSON.parse(/<gladoffice:svg [^>]*>([^<]*)<\/gladoffice:svg>/.exec(text)![1]!) as Record<
    string,
    unknown
  >

const withModel = (text: string, edit: (model: Record<string, unknown>) => void) => {
  const json = /<gladoffice:svg [^>]*>([^<]*)<\/gladoffice:svg>/.exec(text)![1]!
  const model = JSON.parse(json) as Record<string, unknown>
  edit(model)
  return text.replace(json, () => JSON.stringify(model))
}

/** the file without the editor's model: what another program, or Open the markup, reads */
const withoutModel = (text: string) =>
  text.replace(/\n *<metadata>\s*<gladoffice:svg [\s\S]*?<\/gladoffice:svg>\s*<\/metadata>/, '')

const INKSCAPE = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"
  xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.0.dtd" width="100" height="50" viewBox="0 0 100 50">
  <sodipodi:namedview id="namedview1" pagecolor="#ffffff"/>
  <metadata id="metadata1">
    <rdf:RDF>
      <cc:Work rdf:about="">
        <dc:format>image/svg+xml</dc:format>
        <dc:type rdf:resource="http://purl.org/dc/dcmitype/StillImage"/>
        <dc:title>Harbour at dusk</dc:title>
        <dc:creator><cc:Agent><dc:title>Ann Lee; Bo Chen</dc:title></cc:Agent></dc:creator>
        <dc:rights><cc:Agent><dc:title>All rights reserved by Ann</dc:title></cc:Agent></dc:rights>
        <dc:date>2024-05-01</dc:date>
        <dc:source>https://example.com/harbour</dc:source>
        <dc:language>en-GB</dc:language>
        <dc:subject><rdf:Bag><rdf:li>sea</rdf:li><rdf:li>boats</rdf:li></rdf:Bag></dc:subject>
        <dc:description>Boats at the pier.</dc:description>
        <cc:license rdf:resource="http://creativecommons.org/licenses/by/4.0/"/>
      </cc:Work>
    </rdf:RDF>
  </metadata>
  <rect width="40" height="20" fill="#f00"/>
</svg>`

describe('SVG Info', () => {
  it('a model without info writes no info and no Dublin Core', () => {
    const text = serializeSvgFile(drawing())
    const model = modelJson(text)
    expect(model.info).toBeUndefined()
    expect(text).not.toMatch(/rdf:RDF|dc:/)
    // empty fields are no info
    const empty = serializeSvgFile(drawing({ title: '', keywords: [] }))
    expect(modelJson(empty).info).toBeUndefined()
    expect(empty).not.toMatch(/rdf:RDF/)
  })

  it('info round-trips through the model in field order', () => {
    const project = drawing({
      language: ['en'],
      title: 'T',
      authors: [{ name: 'A', role: 'author' }],
    })
    const text = serializeSvgFile(project)
    const model = modelJson(text)
    // info is part of glad-svg 1.0: no minor
    expect(model.minor).toBeUndefined()
    expect(Object.keys(model.info as object)).toEqual(['title', 'authors', 'language'])
    // a field per line
    expect(text).toMatch(
      /\n {2}"info": \{\n {4}"title": "T",\n {4}"authors": \[\{"name": "A"\}\],\n/,
    )
    const opened = readSvgFile(text, 'a.svg')
    expect(opened.fromMetadata).toBe(true)
    expect(opened.newer).toBeUndefined()
    expect(opened.markupDiffers).toBe(false)
    expect(opened.project.info).toEqual({ title: 'T', authors: [{ name: 'A' }], language: ['en'] })
    expect(serializeSvgFile(opened.project)).toBe(text)
    const full = serializeSvgFile(drawing(INFO))
    expect(readSvgFile(full, 'a.svg').project.info).toEqual(INFO)
    expect(serializeSvgFile(readSvgFile(full, 'a.svg').project)).toBe(full)
  })

  it('a malformed info value refuses the model and an unknown info key is ignored', () => {
    const text = serializeSvgFile(drawing({ title: 'T' }))
    const bad = withModel(text, (m) => {
      ;(m.info as Record<string, unknown>).language = ['not a tag']
    })
    expect(() => deserializeProject(JSON.stringify(modelJson(bad)))).toThrow(/info\.language\[0\]/)
    const unknown = withModel(text, (m) => {
      ;(m.info as Record<string, unknown>).mood = 'calm'
    })
    const result = deserializeProject(JSON.stringify(modelJson(unknown)))
    expect(result.project.info).toEqual({ title: 'T' })
    expect(result.warningMessages).toContainEqual({
      key: 'io.project.unknownField',
      vars: { path: 'project.info.mood' },
    })
  })

  it('the saved file carries the info as Dublin Core that reads back the same', () => {
    const text = serializeSvgFile(drawing(INFO))
    expect(text).toContain('<dc:title>Fox &amp; &lt;Hound&gt;</dc:title>')
    expect(text).toMatch(
      /<dc:subject>\s*<rdf:Bag>\s*<rdf:li>fox<\/rdf:li>\s*<rdf:li>red, orange<\/rdf:li>/,
    )
    expect(text).toMatch(
      /<dc:creator>\s*<rdf:Seq>\s*<rdf:li>\s*<cc:Agent>\s*<dc:title>Jane Doe<\/dc:title>/,
    )
    expect(text).toMatch(/<dc:rights>\s*<cc:Agent>\s*<dc:title>CC-BY-4.0<\/dc:title>/)
    expect(text.match(/<dc:language>/g)).toHaveLength(2)
    // the model's metadata comes first, the Dublin Core right after it, each element a line
    expect(text).toMatch(/<\/gladoffice:svg>\n {2}<\/metadata>\n {2}<metadata>\n {4}<rdf:RDF /)
    expect(text).toMatch(/\n {8}<dc:source>https:\/\/example.com\/fox<\/dc:source>\n/)
    const plain = readSvgFile(withoutModel(text), 'a.svg')
    expect(plain.fromMetadata).toBe(false)
    // roles are not written in Dublin Core
    expect(plain.project.info).toEqual({
      ...INFO,
      authors: [{ name: 'Jane Doe' }, { name: 'Li Wei' }],
    })
    // licenseText when there is no license
    const terms = drawing({ licenseText: 'Ask me first' })
    const read = readSvgFile(withoutModel(serializeSvgFile(terms)), 'a.svg')
    expect(read.project.info).toEqual({ licenseText: 'Ask me first' })
  })

  it("an Inkscape drawing's Dublin Core becomes info and is not kept twice", () => {
    const opened = readSvgFile(INKSCAPE, 'harbour.svg')
    expect(opened.fromMetadata).toBe(false)
    expect(opened.project.info).toEqual({
      title: 'Harbour at dusk',
      description: 'Boats at the pier.',
      keywords: ['sea', 'boats'],
      authors: [{ name: 'Ann Lee' }, { name: 'Bo Chen' }],
      licenseText: 'All rights reserved by Ann',
      source: 'https://example.com/harbour',
      language: ['en-GB'],
    })
    const head = opened.project.preserved?.head.join('') ?? ''
    expect(head).toContain('sodipodi:namedview')
    expect(head).not.toContain('cc:Work')
    const saved = serializeSvgFile(opened.project)
    expect(saved.match(/<cc:Work/g)).toHaveLength(1)
    expect(saved.match(/<dc:title>Harbour at dusk<\/dc:title>/g)).toHaveLength(1)
    expect(readSvgFile(saved, 'harbour.svg').markupDiffers).toBe(false)
    // without dc:rights, the cc:license's address is the license text
    const licensed = INKSCAPE.replace(/<dc:rights>.*<\/dc:rights>/, '')
    expect(readSvgFile(licensed, 'h.svg').project.info?.licenseText).toBe(
      'http://creativecommons.org/licenses/by/4.0/',
    )
  })

  it("only the work's Dublin Core is taken; the rest of <metadata> is kept once", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"
  xmlns:x="https://example.com/x#" width="100" height="50" viewBox="0 0 100 50">
  <metadata id="metadata1">
    <rdf:RDF>
      <cc:Work rdf:about="">
        <dc:format>image/svg+xml</dc:format>
        <dc:title>Harbour at dusk</dc:title>
        <dc:creator><cc:Agent><dc:title>Ann Lee</dc:title></cc:Agent></dc:creator>
        <dc:date>2024-05-01</dc:date>
        <cc:license rdf:resource="http://creativecommons.org/licenses/by-sa/4.0/"/>
      </cc:Work>
      <cc:License rdf:about="http://creativecommons.org/licenses/by-sa/4.0/">
        <cc:permits rdf:resource="http://creativecommons.org/ns#Reproduction"/>
        <cc:requires rdf:resource="http://creativecommons.org/ns#ShareAlike"/>
      </cc:License>
    </rdf:RDF>
    <x:record x:id="r1">kept as is</x:record>
  </metadata>
  <rect width="40" height="20" fill="#f00"/>
</svg>`
    const opened = readSvgFile(svg, 'harbour.svg')
    expect(opened.project.info).toEqual({
      title: 'Harbour at dusk',
      authors: [{ name: 'Ann Lee' }],
      licenseText: 'http://creativecommons.org/licenses/by-sa/4.0/',
    })
    const head = opened.project.preserved?.head.join('') ?? ''
    expect(head).toContain('cc:License')
    expect(head).toContain('x:record')
    expect(head).not.toContain('cc:Work')
    expect(head).not.toContain('Harbour at dusk')
    // the work's fields this editor does not read stay, about the same document
    expect(head).toMatch(/<rdf:Description rdf:about="">\s*<dc:format>image\/svg\+xml<\/dc:format>/)
    expect(head).toContain('<dc:date>2024-05-01</dc:date>')
    const saved = serializeSvgFile(opened.project)
    expect(saved.match(/<cc:Work/g)).toHaveLength(1)
    expect(saved.match(/<dc:title>Harbour at dusk<\/dc:title>/g)).toHaveLength(1)
    expect(saved).toMatch(
      /<cc:permits rdf:resource="http:\/\/creativecommons.org\/ns#Reproduction"/,
    )
    expect(saved).toMatch(/<cc:requires rdf:resource="http:\/\/creativecommons.org\/ns#ShareAlike"/)
    expect(saved).toContain('<x:record x:id="r1">kept as is</x:record>')
    expect(readSvgFile(saved, 'harbour.svg').markupDiffers).toBe(false)
    // the markup alone reads the same info and keeps the rest once
    const again = readSvgFile(withoutModel(saved), 'harbour.svg').project
    expect(again.info).toEqual(opened.project.info)
    expect(again.preserved?.head.join('').match(/cc:License /g)).toHaveLength(1)
  })

  it('of two works the one about the document is read and the other kept', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/" viewBox="0 0 10 10">
  <metadata>
    <rdf:RDF>
      <cc:Work rdf:about="photo.jpg"><dc:title>The photo</dc:title></cc:Work>
      <cc:Work rdf:about=""><dc:title>The drawing</dc:title></cc:Work>
    </rdf:RDF>
  </metadata>
  <rect width="5" height="5"/>
</svg>`
    const opened = readSvgFile(svg, 'two.svg')
    expect(opened.project.info).toEqual({ title: 'The drawing' })
    const head = opened.project.preserved?.head.join('') ?? ''
    expect(head).toMatch(/<cc:Work rdf:about="photo.jpg">\s*<dc:title>The photo<\/dc:title>/)
    expect(head).not.toContain('The drawing')
    const saved = serializeSvgFile(opened.project)
    expect(saved.match(/<cc:Work/g)).toHaveLength(2)
    expect(saved.match(/<dc:title>The drawing<\/dc:title>/g)).toHaveLength(1)
    // re-read from the markup alone, the drawing's work is still the one read
    expect(readSvgFile(withoutModel(saved), 'two.svg').project.info).toEqual({
      title: 'The drawing',
    })
  })

  it("a title's other alternatives stay with their language", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/" viewBox="0 0 10 10">
  <metadata>
    <rdf:RDF>
      <cc:Work rdf:about="">
        <dc:title><rdf:Alt><rdf:li xml:lang="en">Harbour</rdf:li><rdf:li xml:lang="de">Hafen</rdf:li></rdf:Alt></dc:title>
        <dc:description><rdf:Alt><rdf:li xml:lang="fr">Le port</rdf:li><rdf:li xml:lang="x-default">The harbour</rdf:li></rdf:Alt></dc:description>
        <dc:source rdf:resource="https://example.com/harbour"/>
        <dc:creator/>
      </cc:Work>
    </rdf:RDF>
  </metadata>
  <rect width="5" height="5"/>
</svg>`
    const opened = readSvgFile(svg, 'alt.svg')
    // x-default first, else the first alternative
    expect(opened.project.info).toEqual({ title: 'Harbour', description: 'The harbour' })
    const head = opened.project.preserved?.head.join('') ?? ''
    expect(head).toMatch(/<rdf:Description rdf:about="">/)
    expect(head).toMatch(
      /<dc:title><rdf:Alt><rdf:li xml:lang="de">Hafen<\/rdf:li><\/rdf:Alt><\/dc:title>/,
    )
    expect(head).toMatch(
      /<dc:description><rdf:Alt><rdf:li xml:lang="fr">Le port<\/rdf:li><\/rdf:Alt><\/dc:description>/,
    )
    expect(head).not.toContain('>Harbour<')
    expect(head).not.toContain('The harbour')
    // a value given only by its resource is not read and stays; an empty field goes
    expect(head).toContain('<dc:source rdf:resource="https://example.com/harbour"/>')
    expect(head).not.toContain('dc:creator')
    const saved = serializeSvgFile(opened.project)
    expect(saved.match(/<cc:Work/g)).toHaveLength(1)
    expect(saved).toContain('Hafen')
    expect(saved).toContain('Le port')
  })

  it("a work's own attribute stays", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/"
  xmlns:cat="https://example.com/catalog#" viewBox="0 0 10 10">
  <metadata>
    <rdf:RDF>
      <cc:Work rdf:about="" cat:id="A-17">
        <dc:title>Harbour</dc:title>
      </cc:Work>
    </rdf:RDF>
  </metadata>
  <rect width="5" height="5"/>
</svg>`
    const opened = readSvgFile(svg, 'cat.svg')
    expect(opened.project.info).toEqual({ title: 'Harbour' })
    const head = opened.project.preserved?.head.join('') ?? ''
    expect(head).toMatch(/<rdf:Description [^>]*cat:id="A-17"/)
    expect(head).not.toContain('Harbour')
    const saved = serializeSvgFile(opened.project)
    expect(saved).toContain('cat:id="A-17"')
    expect(saved.match(/<cc:Work/g)).toHaveLength(1)
  })

  it('a plain title and desc give the title and description', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title> Logo </title><desc>A red box</desc>' +
      '<rect width="5" height="5"/></svg>'
    const opened = readSvgFile(svg, 'logo.svg')
    expect(opened.project.info).toEqual({ title: 'Logo', description: 'A red box' })
    // they stay in the drawing
    expect(opened.project.preserved?.head.join('')).toContain('<title> Logo </title>')
    // a Dublin Core title wins over the plain one
    const both = INKSCAPE.replace('<rect ', '<title>Other</title><rect ')
    expect(readSvgFile(both, 'h.svg').project.info?.title).toBe('Harbour at dusk')
    // nothing to read: no info
    const bare =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>'
    expect(readSvgFile(bare, 'b.svg').project.info).toBeUndefined()
  })

  it('the model wins over a changed Dublin Core block', () => {
    const text = serializeSvgFile(drawing({ title: 'Model title' }))
    const changed = text.replace('<dc:title>Model title</dc:title>', '<dc:title>Edited</dc:title>')
    const opened = readSvgFile(changed, 'a.svg')
    expect(opened.fromMetadata).toBe(true)
    expect(opened.markupDiffers).toBe(true)
    expect(opened.project.info).toEqual({ title: 'Model title' })
    // Open the markup instead reads the block
    expect(opened.importMarkup().project.info).toEqual({ title: 'Edited' })
  })

  it('the static and animated exports carry the Dublin Core block and the optimized one follows Remove metadata', async () => {
    const project = drawing({ title: 'Exported', authors: [{ name: 'Jane' }] })
    for (const svg of [exportStaticSvg(project), exportAnimatedSvg(project, { loop: true })]) {
      expect(svg).toContain('<dc:title>Exported</dc:title>')
      expect(svg).not.toContain('gladoffice:svg')
      expect(readSvgFile(svg, 'e.svg').project.info).toEqual(project.info)
    }
    expect(await optimizedSvg(project, DEFAULT_OPTIMIZE_OPTIONS)).not.toMatch(/rdf:RDF|dc:title/)
    const keep = {
      ...DEFAULT_OPTIMIZE_OPTIONS,
      plugins: { ...DEFAULT_OPTIMIZE_OPTIONS.plugins, removeMetadata: false },
    }
    expect(await optimizedSvg(project, keep)).toContain('<dc:title>Exported</dc:title>')
  })
})
