// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Templates: what the build writes for the template site.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { decodeWords, decodeCjk, idsFingerprint } from '@gladoffice/artboard/search/staged-file.mjs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  musicLibraryOut,
  svgLibraryCount,
  svgLibraryMotions,
  svgLibraryPacks,
  writeMusicLibrary,
  writeSvgLibrary,
  writeSvgSamples,
} from '../config/music-library'
import { headersForPath, parseStaticHeaders } from '../config/static-headers'
import {
  allowSiteFetch,
  allowTemplateImages,
  hasMotionPreviews,
  libraryFolder,
  templateSiteBase,
  writeTemplateFiles,
  writeTemplateSite,
} from '../config/template-site'
import { altFiles } from '@gladoffice/templates/picture-alts'
import { TEMPLATE_SHARDS, templateShardFile } from '@gladoffice/templates/shards'

/** a new folder in the OS temp dir, removed when the test ends (a site build writes thousands of files) */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** template `id` as the template files at `out` serve it, read through its shard */
function served(out: string, id: string) {
  return JSON.parse(readFileSync(join(out, templateShardFile(id)), 'utf8'))[id]
}

/** the paths under `dir`, sorted, with `/` on Windows too (readdirSync gives `\` there) */
function pathsUnder(dir: string) {
  return readdirSync(dir, { recursive: true })
    .map((name) => String(name).replaceAll('\\', '/'))
    .sort()
}

describe('template site build', () => {
  it('writes the music library beside the template files in either build mode', () => {
    const root = tempDir('gladoffice-music-library-')
    const library = join(root, 'library')
    mkdirSync(join(library, 'pieces'), { recursive: true })
    mkdirSync(join(library, 'i18n'))
    writeFileSync(join(library, 'catalog.json'), '{}')
    writeFileSync(join(library, 'search.json'), '{}')
    writeFileSync(join(library, 'i18n', 'fr.json'), '{}')
    writeFileSync(join(library, 'pieces', 'lofi-01.gladmusic'), '{}')
    // the template site (dist-tmpl/music/) and a build's own folder (dist/templates/music/)
    for (const out of [
      join(root, 'dist-tmpl', 'music'),
      join(root, 'dist', 'templates', 'music'),
    ]) {
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, 'stale.json'), '{}')
      expect(writeMusicLibrary(library, out)).toBe(4)
      expect(pathsUnder(out)).toEqual([
        'catalog.json',
        'i18n',
        'i18n/fr.json',
        'pieces',
        'pieces/lofi-01.gladmusic',
        'search.json',
      ])
    }
  })

  it('writes the svg samples beside the template files', () => {
    const root = tempDir('gladoffice-svg-samples-')
    const files = join(root, 'files')
    mkdirSync(join(files, 'thumbs'), { recursive: true })
    writeFileSync(join(files, 'svg-ball.svg'), '<svg/>')
    writeFileSync(join(files, 'thumbs', 'svg-ball.webp'), 'RIFF')
    // the template site (dist-tmpl/svg/) and a build's own folder (dist/templates/svg/)
    for (const out of [join(root, 'dist-tmpl', 'svg'), join(root, 'dist', 'templates', 'svg')]) {
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, 'stale.svg'), '<svg/>')
      expect(writeSvgSamples(files, out)).toBe(2)
      expect(pathsUnder(out)).toEqual(['svg-ball.svg', 'thumbs', 'thumbs/svg-ball.webp'])
    }
    // no samples yet: no folder
    const none = join(root, 'dist', 'templates', 'svg')
    expect(writeSvgSamples(join(root, 'missing'), none)).toBe(0)
    expect(() => readdirSync(none)).toThrow()
  })

  it('writes the svg library beside the svg samples', () => {
    // docs/spec/svg-asset-library.md, 14: the whole folder into the template files' svg/library/
    const root = tempDir('gladoffice-svg-library-')
    const library = join(root, 'library')
    mkdirSync(join(library, 'bundles'), { recursive: true })
    mkdirSync(join(library, 'translations'))
    const packedIndex = '{"format":"glad-svg-library","schema":1,"license":"CC0-1.0","assets":[]}'
    writeFileSync(join(library, 'index.json'), packedIndex)
    writeFileSync(join(library, 'bundles', 'objects--flat-cut.json'), '{"version":1,"assets":{}}')
    writeFileSync(join(library, 'translations', 'pending.json'), '{}')
    const samples = join(root, 'samples')
    mkdirSync(samples)
    writeFileSync(join(samples, 'svg-ball.svg'), '<svg/>')
    for (const svg of [join(root, 'dist-tmpl', 'svg'), join(root, 'dist', 'templates', 'svg')]) {
      // the samples first, as a build writes them, then the library inside their folder
      writeSvgSamples(samples, svg)
      const out = join(svg, 'library')
      expect(writeSvgLibrary(library, out)).toBe(3)
      expect(readFileSync(join(out, 'index.json'), 'utf8')).toBe(packedIndex)
      expect(pathsUnder(svg)).toEqual([
        'library',
        'library/bundles',
        'library/bundles/objects--flat-cut.json',
        'library/index.json',
        'library/translations',
        'library/translations/pending.json',
        'svg-ball.svg',
      ])
    }
    // a build without the pack: no folder and no error, also when the folder is empty
    const none = join(root, 'dist', 'templates', 'svg', 'library')
    expect(writeSvgLibrary(join(root, 'missing'), none)).toBe(0)
    expect(() => readdirSync(none)).toThrow()
    mkdirSync(join(root, 'empty'))
    expect(writeSvgLibrary(join(root, 'empty'), none)).toBe(0)
    expect(() => readdirSync(none)).toThrow()
  })

  it("the svg card counts the library's assets at build time", () => {
    // svg-editor.md, SVG assets: Home's count is the samples plus the library index's assets
    const root = tempDir('gladoffice-svg-count-')
    expect(svgLibraryCount(join(root, 'missing'))).toBe(0)
    writeFileSync(join(root, 'index.json'), 'not json')
    expect(svgLibraryCount(root)).toBe(0)
    writeFileSync(
      join(root, 'index.json'),
      JSON.stringify({ format: 'glad-svg-library', schema: 1, assets: [{}, {}, {}] }),
    )
    expect(svgLibraryCount(root)).toBe(3)
  })

  it('the library packs map each bundle to the pack packs.json pins it to', () => {
    // svg-asset-library.md, 13 Provenance: GLADOFFICE_SVG_LIBRARY_PACKS
    const root = tempDir('gladoffice-svg-packs-')
    expect(svgLibraryPacks(root)).toEqual({})
    const lock = {
      packs: {},
      files: {
        'apps/svg/library/bundles/animals--flat-cut.json': ['a', 1, 'svg-library-20261117s-06.tar'],
        'apps/svg/library/bundles/people--mono-line.json': ['b', 2, 'svg-library-20261120a-01.tar'],
        'apps/svg/library/index.json': ['c', 3, 'svg-library-20261120a-01.tar'],
        'packages/templates/assets/x.webp': ['d', 4, 'img-20261101a-01.tar'],
      },
    }
    writeFileSync(join(root, 'packs.json'), JSON.stringify(lock))
    expect(svgLibraryPacks(root)).toEqual({
      'animals--flat-cut': 'svg-library-20261117s-06',
      'people--mono-line': 'svg-library-20261120a-01',
    })
  })

  it('the build names the library assets with motions of their own', () => {
    // svg-asset-library.md, 10, The Motion menu: GLADOFFICE_SVG_LIBRARY_MOTIONS
    const root = tempDir('gladoffice-svg-motions-')
    expect(svgLibraryMotions(join(root, 'missing'))).toEqual({})
    const assets = [
      { id: 'objects-lamp-flat-cut', motions: ['nod', 'switch-on'] },
      { id: 'objects-crate-flat-cut' },
    ]
    writeFileSync(
      join(root, 'index.json'),
      JSON.stringify({ format: 'glad-svg-library', schema: 1, assets }),
    )
    expect(svgLibraryMotions(root)).toEqual({ 'objects-lamp-flat-cut': ['nod', 'switch-on'] })
  })

  it('writes the music library for its own origin into dist-music, else beside the template files', () => {
    // GLADOFFICE_MUSIC_URL: the folder to upload to the R2 bucket, beside dist/ (resolve, as
    // the build: on Windows the root takes the current drive)
    expect(musicLibraryOut('/repo', '/repo/dist-tmpl', 'https://music0.gladoffice.com/')).toBe(
      resolve('/repo', 'dist-music'),
    )
    expect(musicLibraryOut('/repo', '/repo/dist/templates', 'https://music0.gladoffice.com/')).toBe(
      resolve('/repo', 'dist-music'),
    )
    // without it, the template files' music/ folder, as before
    expect(musicLibraryOut('/repo', '/repo/dist-tmpl', undefined)).toBe(
      resolve('/repo', 'dist-tmpl', 'music'),
    )
    expect(musicLibraryOut('/repo', '/repo/dist/templates', undefined)).toBe(
      resolve('/repo', 'dist', 'templates', 'music'),
    )
  })

  it('ends the template site address with one slash', () => {
    expect(templateSiteBase('https://tmpl0.gladoffice.com')).toBe('https://tmpl0.gladoffice.com/')
    expect(templateSiteBase('https://tmpl0.gladoffice.com//')).toBe('https://tmpl0.gladoffice.com/')
    expect(templateSiteBase('http://127.0.0.1:4175/')).toBe('http://127.0.0.1:4175/')
  })

  it('lets the main site show pictures from the template origin only', () => {
    const csp = "default-src 'self'; img-src 'self' data: blob:; media-src 'self'"
    expect(allowTemplateImages(csp, 'https://tmpl0.gladoffice.com/')).toBe(
      "default-src 'self'; img-src 'self' data: blob: https://tmpl0.gladoffice.com; media-src 'self'",
    )
    expect(() =>
      allowTemplateImages("default-src 'self'", 'https://tmpl0.gladoffice.com/'),
    ).toThrow()
  })

  it('lets the main site play media from the template origin only', () => {
    const csp = "default-src 'self'; img-src 'self' data:; media-src 'self' data: blob:"
    expect(allowTemplateImages(csp, 'https://tmpl0.gladoffice.com/', 'media-src')).toBe(
      "default-src 'self'; img-src 'self' data:; media-src 'self' data: blob: https://tmpl0.gladoffice.com",
    )
    expect(() =>
      allowTemplateImages("default-src 'self'", 'https://tmpl0.gladoffice.com/', 'media-src'),
    ).toThrow(/media-src/)
  })

  // security review 2026-11-13: connect-src lists every site the app fetches from, so it
  // can drop https: (docs/spec/architecture.md, Build and hosting)
  it('lets the main site fetch from the template and music origins', () => {
    const csp = "default-src 'self'; connect-src 'self' blob:; img-src 'self'"
    const once = allowSiteFetch(csp, 'https://tmpl0.gladoffice.com/')
    expect(once).toBe(
      "default-src 'self'; connect-src 'self' blob: https://tmpl0.gladoffice.com; img-src 'self'",
    )
    // the music library beside the templates adds nothing twice
    expect(allowSiteFetch(once, 'https://tmpl0.gladoffice.com/music/')).toBe(once)
    expect(() => allowSiteFetch("default-src 'self'", 'https://tmpl0.gladoffice.com/')).toThrow()
  })

  it('writes every template, every picture and public headers', () => {
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    mkdirSync(join(pkg, 'templates'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'catalog'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'search'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'library'), { recursive: true })
    mkdirSync(join(pkg, 'assets', 'img'), { recursive: true })
    writeFileSync(join(pkg, 'templates', 'a.json'), '{}')
    writeFileSync(join(pkg, 'templates', 'b.json'), '{}')
    writeFileSync(join(pkg, 'assets', 'img', 'sea.webp'), 'x')
    const out = join(root, 'dist-tmpl')
    expect(writeTemplateSite(pkg, out)).toBe(TEMPLATE_SHARDS + 2)
    expect(readdirSync(out).sort()).toEqual([
      '_headers',
      'catalog',
      'img',
      'library',
      'search',
      'template',
    ])
    const headers = headersForPath(
      parseStaticHeaders(readFileSync(join(out, '_headers'), 'utf8')),
      `/${templateShardFile('a')}`,
    )
    expect(headers['Access-Control-Allow-Origin']).toBe('*')
    expect(headers['Cross-Origin-Resource-Policy']).toBe('cross-origin')
  })

  it('writes the translation shards (template-semantics.md, Translations)', () => {
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    mkdirSync(join(pkg, 'templates'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'catalog'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'search'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'library'), { recursive: true })
    mkdirSync(join(pkg, 'assets', 'img'), { recursive: true })
    mkdirSync(join(pkg, 'generated', 'translations', 'fr'), { recursive: true })
    writeFileSync(join(pkg, 'generated', 'translations', 'fr', 'a3.json'), '{}')
    const out = join(root, 'dist-tmpl')
    expect(writeTemplateSite(pkg, out)).toBe(TEMPLATE_SHARDS + 2)
    expect(readdirSync(join(out, 'translations', 'fr'))).toEqual(['a3.json'])
  })

  it('the template files a build serves carry no i18n source hashes', () => {
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    for (const folder of ['templates', 'src/catalog', 'src/search', 'src/library', 'assets/img'])
      mkdirSync(join(pkg, folder), { recursive: true })
    // template-semantics.md, Translations, Source hashes: `i18n.<lang>.source`, one line, last
    const sourced = [
      '{',
      '  "id": "a",',
      '  "name": "Spring Fair",',
      '  "i18n": {',
      '    "zh": {',
      '      "name": "春季集市",',
      '      "source": {"name":"0123abcd","description":"4567ef01","tags":"89abcdef"}',
      '    },',
      '    "fr": {',
      '      "source": {"name":"0123abcd"},',
      '      "name": "Foire de printemps"',
      '    }',
      '  },',
      '  "pages": [{ "id": "p1", "source": {"name":"0123abcd"}, "elements": [] }]',
      '}',
      '',
    ].join('\n')
    const plain = '{\n  "id": "b",\n  "i18n": { "zh": { "name": "春" } }\n}\n'
    writeFileSync(join(pkg, 'templates', 'a.json'), sourced)
    writeFileSync(join(pkg, 'templates', 'b.json'), plain)
    const out = join(root, 'dist', 'templates')
    writeTemplateFiles(pkg, out)
    const a = served(out, 'a')
    expect(a.i18n).toEqual({ zh: { name: '春季集市' }, fr: { name: 'Foire de printemps' } })
    // only i18n entries lose them
    expect(a.pages[0].source).toEqual({ name: '0123abcd' })
    expect(served(out, 'b')).toEqual(JSON.parse(plain))
  })

  // docs/spec/document-accessibility.md, Part G
  it("a template's pictures get the texts of its language", () => {
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    for (const folder of ['templates', 'src/catalog', 'src/search', 'src/library', 'assets/img'])
      mkdirSync(join(pkg, folder), { recursive: true })
    const { langs, files } = altFiles(
      { 'a.webp': { subjectSentence: 'a red kite' } },
      {
        en: { 'b.webp': 'A boat', 'c.webp': '' },
        fr: { 'a.webp': 'Un cerf-volant rouge' },
      },
    )
    for (const [name, texts] of Object.entries({ 'index.json': { altLangs: langs }, ...files }))
      writeFileSync(join(pkg, 'src', 'library', name), JSON.stringify(texts))
    const picture = { type: 'image', role: 'picture', src: 'asset:a.webp' }
    const elements = [
      { ...picture, id: 'plain' },
      { ...picture, id: 'own', alt: 'Ours' },
      { ...picture, id: 'quiet', alt: '' },
      { ...picture, id: 'decoration', role: undefined },
      { id: 'group', type: 'group', children: [{ ...picture, id: 'inner' }] },
      { id: 'deco', type: 'group', deco: 'frame', children: [{ ...picture, id: 'in-deco' }] },
      { ...picture, id: 'seen', src: 'asset:b.webp' },
      { ...picture, id: 'plain-pattern', src: 'asset:c.webp' },
    ]
    for (const lang of ['en', 'fr', 'de'])
      writeFileSync(
        join(pkg, 'templates', `t-${lang}.json`),
        JSON.stringify({ id: `t-${lang}`, lang, pages: [{ id: 'p', elements }] }),
      )
    const out = join(root, 'dist', 'templates')
    writeTemplateFiles(pkg, out)
    const alts = (id: string) =>
      (served(out, id).pages[0].elements as { alt?: string; children?: { alt?: string }[] }[]).map(
        (el) => (el.children ? el.children[0]!.alt : el.alt),
      )
    const none = undefined
    const own = ['Ours', '', none]
    expect(alts('t-en')).toEqual(['A red kite', ...own, 'A red kite', none, 'A boat', ''])
    const kite = 'Un cerf-volant rouge'
    expect(alts('t-fr')).toEqual([kite, ...own, kite, none, none, ''])
    // only the library's own text is marked as such
    const marks = served(out, 't-en').pages[0].elements.map((el: object) => 'extensions' in el)
    expect(marks.slice(0, 3)).toEqual([true, false, false])
    // no text rather than one in another language
    expect(alts('t-de')[0]).toBeUndefined()
  })

  it('a new template adds no file to the template files', () => {
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    for (const folder of ['templates', 'src/catalog', 'src/search', 'src/library', 'assets/img'])
      mkdirSync(join(pkg, folder), { recursive: true })
    const count = (dir: string) =>
      readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length
    writeFileSync(join(pkg, 'templates', 'poster-a.json'), '{"id":"poster-a"}')
    const out = join(root, 'dist', 'templates')
    const before = writeTemplateFiles(pkg, out, { pictures: false })
    const files = count(out)
    expect(before).toBe(TEMPLATE_SHARDS)
    for (let n = 0; n < 50; n++)
      writeFileSync(join(pkg, 'templates', `poster-n${n}.json`), `{"id":"poster-n${n}"}`)
    expect(writeTemplateFiles(pkg, out, { pictures: false })).toBe(before)
    expect(count(out)).toBe(files)
    expect(readdirSync(out).some((name) => name.endsWith('.json'))).toBe(false)
  })

  it('writes the picture index into a folder named by its content', () => {
    // a head and a shard cached in different releases never mix (architecture.md, Templates)
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    for (const folder of ['templates', 'src/catalog', 'src/search', 'src/library'])
      mkdirSync(join(pkg, folder), { recursive: true })
    writeFileSync(join(pkg, 'src', 'library', 'index.json'), '{"subjects":["sea"]}')
    writeFileSync(join(pkg, 'src', 'library', 'a.json'), '[[0]]')
    const out = join(root, 'dist-tmpl')
    const folder = libraryFolder(pkg)
    expect(folder).toMatch(/^library\/[0-9a-f]{12}\/$/)
    writeTemplateFiles(pkg, out, { pictures: false })
    expect(readdirSync(join(out, folder)).sort()).toEqual(['a.json', 'index.json'])
    // the unversioned head names the folder, for a client of any release
    expect(readdirSync(join(out, 'library')).sort()).toEqual([folder.split('/')[1], 'index.json'])
    expect(JSON.parse(readFileSync(join(out, 'library', 'index.json'), 'utf8'))).toEqual({
      subjects: ['sea'],
      rev: folder.split('/')[1],
    })
    writeFileSync(join(pkg, 'src', 'library', 'index.json'), '{"subjects":["sea","sky"]}')
    expect(libraryFolder(pkg)).not.toBe(folder)
  })

  it('writes every template into the shard its id resolves to', () => {
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    for (const folder of ['templates', 'src/catalog', 'src/search', 'src/library', 'assets/img'])
      mkdirSync(join(pkg, folder), { recursive: true })
    const ids = Array.from({ length: 40 }, (_, n) => `website-${n}`)
    for (const id of ids)
      writeFileSync(join(pkg, 'templates', `${id}.json`), `{\n  "id": "${id}",\n  "w": 65.0\n}\n`)
    const out = join(root, 'dist-tmpl')
    writeTemplateSite(pkg, out, { pictures: false })
    for (const id of ids) expect(served(out, id)).toEqual({ id, w: 65 })
    // a shard holds only its own ids, as compact JSON; an empty shard is {}
    const shards = readdirSync(join(out, 'template'))
    expect(shards).toHaveLength(TEMPLATE_SHARDS)
    let held = 0
    for (const name of shards) {
      const text = readFileSync(join(out, 'template', name), 'utf8')
      expect(text).not.toContain('\n')
      const shard = JSON.parse(text) as Record<string, unknown>
      for (const id of Object.keys(shard)) expect(templateShardFile(id)).toBe(`template/${name}`)
      held += Object.keys(shard).length
    }
    expect(held).toBe(ids.length)
  })

  it("writes the main site's templates folder without headers of its own", () => {
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    mkdirSync(join(pkg, 'templates'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'catalog'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'search'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'library'), { recursive: true })
    mkdirSync(join(pkg, 'assets', 'img'), { recursive: true })
    mkdirSync(join(pkg, 'generated', 'translations', 'fr'), { recursive: true })
    writeFileSync(join(pkg, 'templates', 'a.json'), '{}')
    writeFileSync(join(pkg, 'assets', 'img', 'sea.webp'), 'x')
    writeFileSync(join(pkg, 'generated', 'translations', 'fr', 'a3.json'), '{}')
    const out = join(root, 'dist', 'templates')
    expect(writeTemplateFiles(pkg, out)).toBe(TEMPLATE_SHARDS + 2)
    expect(readdirSync(out).sort()).toEqual([
      'catalog',
      'img',
      'library',
      'search',
      'template',
      'translations',
    ])
  })

  it('writes picture thumbnails with the template files', () => {
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    for (const folder of [
      'templates',
      'src/catalog',
      'src/search',
      'src/library',
      'assets/img/thumb',
      'assets/img/offline-thumb',
    ])
      mkdirSync(join(pkg, folder), { recursive: true })
    // only the desktop app's offline mode asks for these, from their own site
    writeFileSync(join(pkg, 'assets', 'img', 'offline-thumb', 'sea.webp'), 'o')
    writeFileSync(join(pkg, 'assets', 'img', 'sea.webp'), 'x')
    writeFileSync(join(pkg, 'assets', 'img', 'thumb', 'sea.webp'), 't')
    const own = join(root, 'dist', 'templates')
    expect(writeTemplateFiles(pkg, own)).toBe(TEMPLATE_SHARDS + 2)
    expect(readdirSync(join(own, 'img')).sort()).toEqual(['sea.webp', 'thumb'])
    expect(readFileSync(join(own, 'img', 'thumb', 'sea.webp'), 'utf8')).toBe('t')
    const site = join(root, 'dist-tmpl')
    expect(writeTemplateSite(pkg, site)).toBe(TEMPLATE_SHARDS + 3)
    expect(readdirSync(join(site, 'img', 'thumb'))).toEqual(['sea.webp'])
  })

  // architecture.md, Templates, Motion previews
  it('copies the motion previews beside the template files when there are any', () => {
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    for (const folder of ['templates', 'src/catalog', 'src/search', 'src/library', 'assets/motion'])
      mkdirSync(join(pkg, folder), { recursive: true })
    writeFileSync(join(pkg, 'assets', 'motion', 'video-a.webp'), 'p')
    writeFileSync(join(pkg, 'assets', 'motion', 'video-a.mp4'), 'c')
    // with a picture site too: the previews stay with the template files
    const site = join(root, 'dist-tmpl')
    expect(writeTemplateSite(pkg, site, { pictures: false })).toBe(TEMPLATE_SHARDS + 3)
    expect(readdirSync(join(site, 'motion')).sort()).toEqual(['video-a.mp4', 'video-a.webp'])
    const own = join(root, 'dist', 'templates')
    expect(writeTemplateFiles(pkg, own, { pictures: false })).toBe(TEMPLATE_SHARDS + 2)
    expect(readFileSync(join(own, 'motion', 'video-a.mp4'), 'utf8')).toBe('c')
    // a checkout without them (the pack not fetched or not published): no folder, no error
    rmSync(join(pkg, 'assets', 'motion'), { recursive: true })
    expect(writeTemplateFiles(pkg, own, { pictures: false })).toBe(TEMPLATE_SHARDS)
    expect(readdirSync(own)).not.toContain('motion')
    // the build asks for posters only when the checkout has them
    expect(hasMotionPreviews(pkg)).toBe(false)
    mkdirSync(join(pkg, 'assets', 'motion'))
    writeFileSync(join(pkg, 'assets', 'motion', 'video-a.mp4'), 'c')
    expect(hasMotionPreviews(pkg)).toBe(false)
    writeFileSync(join(pkg, 'assets', 'motion', 'video-a.webp'), 'p')
    expect(hasMotionPreviews(pkg)).toBe(true)
  })

  it('writes the template files without pictures when a picture site serves them', () => {
    const root = tempDir('gladoffice-template-site-')
    const pkg = join(root, 'templates')
    for (const folder of ['templates', 'src/catalog', 'src/search', 'src/library', 'assets/img'])
      mkdirSync(join(pkg, folder), { recursive: true })
    writeFileSync(join(pkg, 'templates', 'a.json'), '{}')
    writeFileSync(join(pkg, 'assets', 'img', 'sea.webp'), 'x')
    const site = join(root, 'dist-tmpl')
    expect(writeTemplateSite(pkg, site, { pictures: false })).toBe(TEMPLATE_SHARDS + 1)
    expect(readdirSync(site).sort()).toEqual([
      '_headers',
      'catalog',
      'library',
      'search',
      'template',
    ])
    const own = join(root, 'dist', 'templates')
    expect(writeTemplateFiles(pkg, own, { pictures: false })).toBe(TEMPLATE_SHARDS)
    expect(readdirSync(own).sort()).toEqual(['catalog', 'library', 'search', 'template'])
  })
})

it('writes category catalogues, search data and the picture index in either build mode', () => {
  const root = tempDir('gladoffice-catalog-site-')
  const pkg = join(root, 'package')
  for (const folder of ['templates', 'assets/img', 'src/catalog', 'src/search', 'src/library'])
    mkdirSync(join(pkg, folder), { recursive: true })
  const poster = { id: 'poster-a', name: '茶', category: 'poster', tags: [] }
  writeFileSync(join(pkg, 'src/catalog/poster.json'), JSON.stringify([poster]))
  writeFileSync(join(pkg, 'src/search/poster.json'), '{"extras":{"poster-a":{"x":"Hello"}}}')
  writeFileSync(join(pkg, 'src/library/index.json'), '{"version":1}')
  for (const [name, write] of [
    ['local', writeTemplateFiles],
    ['site', writeTemplateSite],
  ] as const) {
    const out = join(root, name)
    // the picture index's head twice: in its folder and, naming it, at library/index.json
    expect(write(pkg, out)).toBe(TEMPLATE_SHARDS + 7 + Number(name === 'site'))
    expect(JSON.parse(readFileSync(join(out, 'catalog/poster.json'), 'utf8'))).toEqual([poster])
    expect(
      JSON.parse(readFileSync(join(out, 'search/poster.json'), 'utf8')).extras['poster-a'].x,
    ).toBe('Hello')
    const words = decodeWords(gunzipSync(readFileSync(join(out, 'search/poster.idx'))))
    expect(words.ids).toBe(idsFingerprint([poster.id]))
    expect(words.keys.split('\n')).toContain('hello')
    const cjk = decodeCjk(gunzipSync(readFileSync(join(out, 'search/poster.cjk'))))
    expect(cjk.keys).toContain('茶'.charCodeAt(0))
    expect(JSON.parse(readFileSync(join(out, libraryFolder(pkg), 'index.json'), 'utf8'))).toEqual({
      version: 1,
    })
  }
})
