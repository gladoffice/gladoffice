// SPDX-License-Identifier: MIT
// A video template's caption cues in the template translations (docs/spec/
// template-semantics.md, Translations, Storage; Sound and captions).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterAll } from 'vitest'
import { applyTranslation, captionProblems, zhTwFromZh } from '../scripts/translations-core.mjs'
import { readFamilies } from '../scripts/build-translations.mjs'
import { sourceHash, staleItems } from '../scripts/translation-sources.mjs'
import { apply, extract, makeJob } from '../tools/translations.mjs'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const ID = 'mobile-video-fixture'
const text = (id: string, value: string) => ({
  id,
  type: 'text',
  x: 0,
  y: 0,
  width: 800,
  height: 120,
  rotation: 0,
  opacity: 1,
  text: value,
  fontFamily: 'Montserrat',
  fontSize: 60,
  fontWeight: 700,
  lineHeight: 1.2,
  letterSpacing: 0,
})
const fixture = () => ({
  id: ID,
  name: 'Morning Run',
  category: 'mobile-video',
  tags: ['a', 'b', 'c'],
  width: 1080,
  height: 1920,
  palette: ['#000', '#fff'],
  pages: [{ id: 'p1', background: '#000', elements: [text('t1', 'Run with us')] }],
  captions: {
    cues: [
      { id: 'c1', start: 0, end: 2000, text: 'Every morning\nat six' },
      { id: 'c2', start: 2000, end: 4000, text: 'Join the club' },
      // no language: never extracted
      { id: 'c3', start: 4000, end: 5000, text: '06:00' },
    ],
  },
})

function root(t: object = fixture()) {
  const dir = tempDir('gladoffice-tr-captions-')
  mkdirSync(join(dir, 'templates'))
  writeFileSync(join(dir, 'templates', `${ID}.json`), JSON.stringify(t))
  return dir
}
const stored = (dir: string, lang: string) =>
  JSON.parse(readFileSync(join(dir, 'translations', lang, `${ID}.json`), 'utf8'))

/** extracts `lang` jobs (stale ones too) and translates every item as `fr` would */
function translate(dir: string, lang: string, stale = false) {
  const jobs = tempDir('gladoffice-tr-captions-jobs-')
  extract({ ids: [ID], lang, out: jobs, root: dir, stale })
  const file = join(jobs, `${ID}.${lang}.json`)
  const job = JSON.parse(readFileSync(file, 'utf8'))
  for (const item of job.items) item.translation = `Fr ${item.text}`
  writeFileSync(file, JSON.stringify(job))
  const results = apply({ dir: jobs, root: dir })
  for (const r of results) expect(r.problems, r.file).toEqual([])
  return job
}

describe('caption cues in the template translations', () => {
  it("a template opens with its caption cues in the reader's language, a cue without a translation in English", () => {
    const t = fixture()
    const out = applyTranslation(
      t,
      { texts: { 'p1/t1': 'Cours avec nous' }, captions: { c1: 'Chaque matin\nà six heures' } },
      'fr',
    ) as ReturnType<typeof fixture>
    expect(out.captions.cues.map((c) => c.text)).toEqual([
      'Chaque matin\nà six heures',
      'Join the club',
      '06:00',
    ])
    // ids and times stay; the source is untouched (it is shared)
    expect(out.captions.cues.map((c) => [c.id, c.start, c.end])).toEqual(
      t.captions.cues.map((c) => [c.id, c.start, c.end]),
    )
    expect(t.captions.cues[0]!.text).toBe('Every morning\nat six')
    // zh-TW is generated from zh, captions included
    const tw = zhTwFromZh(
      t,
      { texts: {}, captions: { c2: '加入俱乐部' } },
      (s: string) => s.replace('俱乐部', '俱樂部'),
      readFamilies(),
    )
    expect(tw.captions).toEqual({ c2: '加入俱樂部' })
  })

  it('the translation jobs carry the caption cues and apply them', () => {
    const job = makeJob(fixture(), 'en', 'fr')!
    // after the texts, each cue with language: its key, role and lines, no box
    expect(job.items.filter((i: { key: string }) => i.key.startsWith('cue:'))).toEqual([
      { key: 'cue:c1', role: 'caption', text: 'Every morning\nat six', lines: 2 },
      { key: 'cue:c2', role: 'caption', text: 'Join the club', lines: 1 },
    ])
    const dir = root()
    translate(dir, 'fr')
    expect(stored(dir, 'fr')).toEqual({
      texts: { 'p1/t1': 'Fr Run with us' },
      captions: { c1: 'Fr Every morning\nat six', c2: 'Fr Join the club' },
      // the template has no French name: the job asks for it
      name: 'Fr Morning Run',
      source: {
        'p1/t1': sourceHash('Run with us'),
        'cue:c1': sourceHash('Every morning\nat six'),
        'cue:c2': sourceHash('Join the club'),
        name: sourceHash('Morning Run'),
      },
    })
    // a cue the template does not have is refused
    const jobs = tempDir('gladoffice-tr-captions-bad-')
    const bad = { ...makeJob(fixture(), 'en', 'es')!, items: [] as object[] }
    bad.items.push({ key: 'cue:nope', role: 'caption', text: 'Hello', translation: 'Hola' })
    writeFileSync(join(jobs, `${ID}.es.json`), JSON.stringify(bad))
    expect(apply({ dir: jobs, root: dir })[0]!.problems).toEqual([
      `cue:nope: no such caption cue in ${ID}`,
    ])
  })

  it('a changed caption cue is stale', () => {
    const dir = root()
    translate(dir, 'fr')
    const t = fixture()
    expect(staleItems(t, stored(dir, 'fr'))).toEqual([])
    t.captions.cues[1]!.text = 'Join the running club'
    // a new cue with language has no hash yet
    t.captions.cues.push({ id: 'c4', start: 5000, end: 6000, text: 'See you there' })
    expect(staleItems(t, stored(dir, 'fr'))).toEqual([
      { key: 'cue:c2', reason: 'changed' },
      { key: 'cue:c4', reason: 'new' },
    ])
    // a stale job carries them with their previous translation and merges them
    writeFileSync(join(dir, 'templates', `${ID}.json`), JSON.stringify(t))
    const job = translate(dir, 'fr', true)
    expect(job.items.map((i: { key: string; previous?: string }) => [i.key, i.previous])).toEqual([
      ['cue:c2', 'Fr Join the club'],
      ['cue:c4', undefined],
    ])
    expect(stored(dir, 'fr').captions).toEqual({
      c1: 'Fr Every morning\nat six',
      c2: 'Fr Join the running club',
      c4: 'Fr See you there',
    })
    expect(staleItems(t, stored(dir, 'fr'))).toEqual([])
  })

  it('shipped translations name existing caption cues', () => {
    const t = fixture()
    expect(captionProblems(t, { texts: {}, captions: { c1: 'Un', c2: 'Deux' } })).toEqual([])
    expect(captionProblems(t, { texts: {}, captions: { c9: 'Neuf' } })).toEqual([
      'captions: no cue "c9" in the template',
    ])
    expect(
      captionProblems({ ...t, captions: undefined }, { texts: {}, captions: { c1: 'Un' } }),
    ).toEqual(['captions: no cue "c1" in the template'])
  })
})
