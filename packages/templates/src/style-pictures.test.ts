// SPDX-License-Identifier: MIT
// IMAGES.md, Style pictures: the import tool, the validator and the crop flag rule.
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadAssets } from '../scripts/assets-core.mjs'
import { loadCatalog } from '../scripts/validate-core.mjs'
import { pictureFitsSlot, SQUARE_TIGHT_MIN_ASPECT } from '../scripts/picture-library.mjs'
import { checkStylePictures, stimuliNotImported } from '../scripts/style-pictures-core.mjs'
import { importStylePictures, stylePictureRecord } from '../tools/images/import-style-pictures.mjs'
import { NEW_PICTURE_SITE } from '../scripts/picture-sites.mjs'
import { stylePictureFile } from '@gladoffice/stylepick/picker/pictures'

/** A WebP file (VP8X header) of `width`×`height`, padded to `bytes`. */
function webp(width: number, height: number, bytes = 64, seed = 0): Buffer {
  const buf = Buffer.alloc(Math.max(bytes, 30), seed)
  buf.write('RIFF', 0, 'ascii')
  buf.writeUInt32LE(buf.length - 8, 4)
  buf.write('WEBPVP8X', 8, 'ascii')
  buf.writeUInt32LE(10, 16)
  buf.writeUInt32LE(0, 20)
  buf.writeUIntLE(width - 1, 24, 3)
  buf.writeUIntLE(height - 1, 27, 3)
  return buf
}

const sha = (buf: Buffer) => createHash('sha256').update(buf).digest('hex')
const styles = new Map([
  ['ink-wash', 'east-asian'],
  ['photo-editorial', 'photo'],
  ['geo-abstract', 'visual'],
])
const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

type Row = Record<string, unknown> & { id: string }

/** A temporary assets folder, a source folder with `ids`' pictures, and their rows. */
function fixture(ids: string[], { seed = 0 } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-style-pictures-'))
  roots.push(root)
  const assets = join(root, 'assets')
  mkdirSync(join(assets, 'img'), { recursive: true })
  writeFileSync(
    join(assets, 'manifest.json'),
    `${JSON.stringify({ version: 1, assets: { 'zz-template.webp': { kind: 'photo' } } }, null, 2)}\n`,
  )
  const from = join(root, 'from')
  mkdirSync(join(from, 'thumb'), { recursive: true })
  const sources = join(root, 'sources')
  mkdirSync(sources)
  return { root, assets, from, sources, rows: ids.map((id) => addRow(from, sources, id, seed)) }
}

function addRow(from: string, sources: string, id: string, seed = 0): Row {
  const [style, theme] = id.split('--') as [string, string]
  const picture = webp(1200, 800, 300 + seed, seed)
  const thumb = webp(600, 400, 100)
  writeFileSync(join(from, `${id}.webp`), picture)
  writeFileSync(join(from, 'thumb', `${id}.webp`), thumb)
  const code = style === 'geo-abstract'
  if (code) writeFileSync(join(sources, `${id}.svg`), '<svg viewBox="0 0 1200 800"/>')
  return {
    id,
    style,
    theme,
    method: code ? 'code' : 'image',
    generator: theme === 'person' ? 'Dot: image_gen; model not reported' : 'image_gen.imagegen',
    prompt: `A ${theme} in ${style}.`,
    createdAt: '2026-10-20T10:45:21.550Z',
    width: 1200,
    height: 800,
    bytes: picture.length,
    thumbBytes: thumb.length,
    sha256: sha(picture),
    palette: [
      { hex: '#56402C', area: 0.2 },
      { hex: '#816D5D', area: 0.4 },
    ],
    status: 'accepted',
    license: 'CC0-1.0',
    ...(theme === 'person' ? { flags: ['crop-square-tight'] } : {}),
  }
}

const read = (file: string) => readFileSync(file, 'utf8')

describe('the crop flag', () => {
  it('a crop-square-tight picture is skipped for a slot narrower than 1.3:1', () => {
    const tight = { flags: ['crop-square-tight'] }
    expect(SQUARE_TIGHT_MIN_ASPECT).toBe(1.3)
    expect(pictureFitsSlot(tight, { width: 1200, height: 800 })).toBe(true)
    expect(pictureFitsSlot(tight, { width: 130, height: 100 })).toBe(true)
    expect(pictureFitsSlot(tight, { width: 129, height: 100 })).toBe(false)
    expect(pictureFitsSlot(tight, { width: 500, height: 500 })).toBe(false)
    expect(pictureFitsSlot(tight, { width: 400, height: 600 })).toBe(false)
    // pictures without the flag fit any slot here; aspect ranking is the ranking's job
    expect(pictureFitsSlot({}, { width: 400, height: 600 })).toBe(true)
    expect(pictureFitsSlot({ flags: [] }, { width: 1, height: 9 })).toBe(true)
  })
})

describe('import-style-pictures', () => {
  it('imports every accepted row with its thumbnail and record', () => {
    const { assets, from, sources, rows } = fixture([
      'ink-wash--still',
      'photo-editorial--person',
      'geo-abstract--scene',
    ])
    rows.push({ ...rows[0]!, id: 'ink-wash--scene', theme: 'scene', status: 'needs-human' })
    const report = importStylePictures({ rows, folders: [from], sources, root: assets, styles })
    expect(report.added).toEqual([
      'img2-geo-abstract--scene.webp',
      'img2-ink-wash--still.webp',
      'img2-photo-editorial--person.webp',
    ])
    expect(report).toMatchObject({ updated: [], unchanged: 0, skipped: 1, copied: 7, kept: [] })
    const manifest = JSON.parse(read(join(assets, 'manifest.json'))).assets
    // earlier records stay first; new ones follow in name order
    expect(Object.keys(manifest)).toEqual(['zz-template.webp', ...report.added])
    expect(manifest['img2-photo-editorial--person.webp']).toEqual({
      kind: 'photo',
      method: 'native',
      generator: 'Dot: image_gen; model not reported',
      prompt: 'A person in photo-editorial.',
      author: 'Dot',
      license: 'CC0-1.0',
      createdAt: '2026-10-20',
      width: 1200,
      height: 800,
      bytes: 300,
      origin: 'stylepick',
      styles: ['photo-editorial'],
      subject: 'person',
      palette: ['#816D5D', '#56402C'],
      flags: ['crop-square-tight'],
      sha256: rows[1]!.sha256,
      thumb: { width: 600, height: 400, bytes: 100 },
    })
    expect(manifest['img2-ink-wash--still.webp']).toMatchObject({
      kind: 'illustration',
      author: 'Codex (byeskills)',
      subject: 'still-life',
    })
    expect(manifest['img2-ink-wash--still.webp'].flags).toBeUndefined()
    expect(manifest['img2-geo-abstract--scene.webp']).toMatchObject({
      method: 'code',
      source: 'src/geo-abstract--scene.svg',
      subject: 'landscape',
    })
    expect(readdirSync(join(assets, 'img', 'thumb')).sort()).toEqual(report.added)
    expect(existsSync(join(assets, 'src', 'geo-abstract--scene.svg'))).toBe(true)
    expect(existsSync(join(assets, 'img', 'img2-ink-wash--scene.webp'))).toBe(false)
    expect(checkStylePictures(new Set(styles.keys()), loadAssets(assets))).toEqual([])
  })

  it('running the import again changes nothing', () => {
    const { assets, from, sources, rows } = fixture(['ink-wash--still', 'geo-abstract--still'])
    importStylePictures({ rows, folders: [from], sources, root: assets, styles })
    const before = read(join(assets, 'manifest.json'))
    const report = importStylePictures({ rows, folders: [from], sources, root: assets, styles })
    expect(report).toMatchObject({ added: [], updated: [], unchanged: 2, copied: 0 })
    expect(read(join(assets, 'manifest.json'))).toBe(before)
  })

  it('imports the new rows when the manifest grows and keeps pictures it no longer lists', () => {
    const { assets, from, sources, rows } = fixture(['ink-wash--still', 'ink-wash--scene'])
    importStylePictures({ rows: rows.slice(0, 1), folders: [from], root: assets, styles })
    const grown = [...rows, addRow(from, sources, 'photo-editorial--still')]
    let report = importStylePictures({ rows: grown, folders: [from], root: assets, styles })
    expect(report).toMatchObject({ unchanged: 1, copied: 4 })
    expect(report.added).toEqual(['img2-ink-wash--scene.webp', 'img2-photo-editorial--still.webp'])
    expect(Object.keys(JSON.parse(read(join(assets, 'manifest.json'))).assets)).toEqual([
      'zz-template.webp',
      'img2-ink-wash--still.webp',
      'img2-ink-wash--scene.webp',
      'img2-photo-editorial--still.webp',
    ])
    report = importStylePictures({ rows: grown.slice(1), folders: [from], root: assets, styles })
    expect(report.kept).toEqual(['img2-ink-wash--still.webp'])
    expect(existsSync(join(assets, 'img', 'img2-ink-wash--still.webp'))).toBe(true)
  })

  it('re-imports a picture whose hash changed', () => {
    const { assets, from, sources, rows } = fixture(['ink-wash--still'])
    importStylePictures({ rows, folders: [from], root: assets, styles })
    const [row] = [addRow(from, sources, 'ink-wash--still', 7)]
    const report = importStylePictures({ rows: [row!], folders: [from], root: assets, styles })
    expect(report).toMatchObject({ updated: ['img2-ink-wash--still.webp'], copied: 1 })
    expect(sha(readFileSync(join(assets, 'img', 'img2-ink-wash--still.webp')))).toBe(row!.sha256)
    expect(
      stimuliNotImported([row!], JSON.parse(read(join(assets, 'manifest.json'))).assets),
    ).toEqual([])
  })

  it('a row that does not match its files stops the import before it writes anything', () => {
    const { assets, from, rows } = fixture([
      'ink-wash--still',
      'ink-wash--scene',
      'photo-editorial--still',
      'geo-abstract--still',
    ])
    rows[0]!.sha256 = '0'.repeat(64)
    rows[1]!.bytes = 1
    rmSync(join(from, 'thumb', 'photo-editorial--still.webp'))
    const before = read(join(assets, 'manifest.json'))
    const run = () => importStylePictures({ rows, folders: [from], root: assets, styles })
    expect(run).toThrow(/4 problem\(s\); nothing imported/)
    expect(run).toThrow(/ink-wash--still: picture SHA-256/)
    expect(run).toThrow(/ink-wash--scene: picture has 300 bytes, the manifest says 1/)
    expect(run).toThrow(/photo-editorial--still: thumbnail .* not found/)
    expect(run).toThrow(/geo-abstract--still: made in code: its source .* needs --sources/)
    expect(read(join(assets, 'manifest.json'))).toBe(before)
    expect(readdirSync(join(assets, 'img'))).toEqual([])
  })

  it('refuses unknown styles, bad ids, unknown flags and missing pictures', () => {
    const { assets, from, rows } = fixture(['ink-wash--still'])
    const bad = [
      { ...rows[0]!, id: 'ink-wash--night', theme: 'night' },
      { ...rows[0]!, id: 'nouveau--still', style: 'nouveau' },
      { ...rows[0]!, flags: ['tight'] },
      { ...rows[0]!, id: 'ink-wash--person', theme: 'person' },
    ]
    for (const row of bad)
      expect(() =>
        importStylePictures({ rows: [row], folders: [from], root: assets, styles }),
      ).toThrow(/id must be|unknown style|unknown flag|not found/)
  })

  it("a new style's pictures go to the open picture site and the row says so", () => {
    const { assets, from, sources, rows } = fixture(['ink-wash--scene'])
    // a picture imported before 2026-11-22: on img0, its row without `site`; it keeps its name
    const manifest = JSON.parse(read(join(assets, 'manifest.json')))
    manifest.assets['ink-wash--scene.webp'] = stylePictureRecord(rows[0], 'east-asian', {
      width: 600,
      height: 400,
      bytes: 100,
    })
    writeFileSync(join(assets, 'manifest.json'), JSON.stringify(manifest))
    const fresh = [
      addRow(from, sources, 'ink-wash--scene', 3),
      addRow(from, sources, 'photo-editorial--still'),
    ]
    const report = importStylePictures({ rows: fresh, folders: [from], root: assets, styles })
    expect(report.sited).toEqual(['photo-editorial--still'])
    expect(fresh.map((row) => row.site)).toEqual([undefined, NEW_PICTURE_SITE])
    expect(report.updated).toEqual(['ink-wash--scene.webp'])
    expect(report.added).toEqual(['img2-photo-editorial--still.webp'])
    expect(existsSync(join(assets, 'img', 'img2-photo-editorial--still.webp'))).toBe(true)
    expect(existsSync(join(assets, 'img', 'thumb', 'img2-photo-editorial--still.webp'))).toBe(true)
    expect(
      stimuliNotImported(fresh, JSON.parse(read(join(assets, 'manifest.json'))).assets),
    ).toEqual([])
    // a row named for a closed site may not add a picture there
    const closed = { ...addRow(from, sources, 'geo-abstract--still'), site: 1 }
    expect(() =>
      importStylePictures({ rows: [closed], folders: [from], sources, root: assets, styles }),
    ).toThrow(/geo-abstract--still: .*picture site 1 is closed/)
  })

  it('never overwrites a picture of another origin', () => {
    const { assets, from, rows } = fixture(['ink-wash--still'])
    const manifest = JSON.parse(read(join(assets, 'manifest.json')))
    manifest.assets['ink-wash--still.webp'] = { kind: 'photo' }
    writeFileSync(join(assets, 'manifest.json'), JSON.stringify(manifest))
    expect(() => importStylePictures({ rows, folders: [from], root: assets, styles })).toThrow(
      /another picture/,
    )
  })
})

describe('style picture validation', () => {
  it('reports a broken record, picture or thumbnail', () => {
    const { assets, from, rows } = fixture(['ink-wash--still', 'photo-editorial--person'])
    importStylePictures({ rows, folders: [from], root: assets, styles })
    const path = join(assets, 'manifest.json')
    const manifest = JSON.parse(read(path))
    const still = manifest.assets['img2-ink-wash--still.webp']
    still.subject = 'landscape'
    still.flags = ['tight']
    still.license = ''
    manifest.assets['img2-photo-editorial--person.webp'].thumb.bytes = 5
    writeFileSync(path, JSON.stringify(manifest))
    writeFileSync(join(assets, 'img', 'thumb', 'stray.webp'), webp(600, 400))
    writeFileSync(join(assets, 'img', 'thumb', 'img2-photo-editorial--person.webp'), webp(600, 600))
    const errors = checkStylePictures(new Set(['ink-wash']), loadAssets(assets)).join('\n')
    expect(errors).toMatch(/ink-wash--still.webp": license required/)
    expect(errors).toMatch(/subject must be "still-life"/)
    expect(errors).toMatch(/unknown flag "tight"/)
    expect(errors).toMatch(/unknown style "photo-editorial"/)
    expect(errors).toMatch(/thumbnail is 600×600, recorded 600×400/)
    expect(errors).toMatch(/thumbnail bytes 64 ≠ recorded 5/)
    expect(errors).toMatch(/"thumb\/stray.webp" has no picture record/)
  })

  it('validates a style picture on another picture site', () => {
    const { assets, from, sources, rows } = fixture(['ink-wash--still'])
    importStylePictures({ rows, folders: [from], sources, root: assets, styles })
    const loaded = loadAssets(assets)
    expect(Object.keys(loaded.manifest)).toContain('img2-ink-wash--still.webp')
    expect(checkStylePictures(new Set(styles.keys()), loaded)).toEqual([])
    loaded.manifest['img2-ink-wash--still.webp']!.styles = ['photo-editorial']
    expect(checkStylePictures(new Set(styles.keys()), loaded).join('\n')).toMatch(
      /styles must be \["ink-wash"\]/,
    )
  })

  it('every style picture is valid', () => {
    const catalog = loadCatalog()
    expect(checkStylePictures(catalog.STYLES, catalog.ASSETS)).toEqual([])
  })

  it('every stylepick stimulus has a picture record and its files', () => {
    const file = join(import.meta.dirname, '..', '..', 'stylepick', 'stimuli', 'manifest.json')
    const rows = JSON.parse(read(file)) as Row[]
    const { manifest, files } = loadAssets()
    expect(rows.length).toBeGreaterThan(2000)
    expect(stimuliNotImported(rows, manifest)).toEqual([])
    for (const row of rows) expect(files.has(stylePictureFile(row)), row.id).toBe(true)
  })
})
