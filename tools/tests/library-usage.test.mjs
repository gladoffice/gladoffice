// SPDX-License-Identifier: Apache-2.0
// docs/spec/libraries.md, 8. Browse order: the counts of the templates that use each SVG asset
// and each sound.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { soundUses, usagePaths, usageText, writeLibraryUsage } from '../library-usage.mjs'
import { assetUses } from '../svg-assets/usage.mjs'

const tempDirs = []
after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

const FOX = 'animals-fox-rounded-cartoon'
const CAT = 'animals-cat-tabby-rounded-cartoon'

const page = (elements, extra = {}) => ({ elements, ...extra })
const templates = () => [
  // the fox twice (once in a group) and a pixel map naming the cat: one template each
  {
    id: 'a',
    pages: [
      page([
        { type: 'group', assetId: FOX, children: [{ type: 'group', assetId: FOX }] },
        { type: 'image', assetIds: [CAT, FOX] },
      ]),
    ],
  },
  // the fox on two pages, an effect's sound, a page's transition sound and an sfx clip
  {
    id: 'b',
    pages: [
      page([{ type: 'group', assetId: FOX, effects: [{ type: 'fade', sound: 'whoosh' }] }], {
        transitionSound: 'chime',
      }),
      page([{ type: 'group', assetId: FOX }], { transitionSound: 'whoosh' }),
    ],
    audio: [{ track: 'sfx', src: 'pop', at: 0 }],
  },
  // a sound file is no sound id; a name is no use
  {
    id: 'c',
    name: FOX,
    pages: [page([{ type: 'audio', src: 'data:audio/wav;base64,AAAA', sound: 'x.wav' }])],
  },
]

test('asset uses count each template once, assetIds included', () => {
  const uses = assetUses(templates())
  assert.deepEqual(Object.fromEntries(uses), { [FOX]: 2, [CAT]: 1 })
})

test('sound uses count effects, page transitions and audio clips', () => {
  const uses = soundUses(templates())
  assert.deepEqual(Object.fromEntries(uses), { whoosh: 1, chime: 1, pop: 1 })
})

test('the usage files are rebuilt from the templates', () => {
  const repo = mkdtempSync(join(tmpdir(), 'gladoffice-library-usage-'))
  tempDirs.push(repo)
  const paths = usagePaths(repo)
  mkdirSync(join(paths.svg, '..'), { recursive: true })
  mkdirSync(join(paths.sounds, '..'), { recursive: true })
  const list = templates()
  assert.deepEqual(writeLibraryUsage(list, repo), { svg: 2, sounds: 3 })
  const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
  assert.deepEqual(read(paths.svg), { version: 1, uses: { [CAT]: 1, [FOX]: 2 } })
  assert.deepEqual(read(paths.sounds), { version: 1, uses: { chime: 1, pop: 1, whoosh: 1 } })
  // a new template that uses the cat counts on the next build
  list.push({ id: 'd', pages: [page([{ type: 'group', assetId: CAT }])] })
  writeLibraryUsage(list, repo)
  assert.deepEqual(read(paths.svg).uses, { [CAT]: 2, [FOX]: 2 })
  // ids in code-point order, one per line; no use, no entry
  assert.equal(
    usageText(
      new Map([
        ['b', 1],
        ['a', 2],
        ['z', 0],
      ]),
    ),
    '{\n  "version": 1,\n  "uses": {\n    "a": 2,\n    "b": 1\n  }\n}\n',
  )
  assert.equal(usageText(new Map()), '{\n  "version": 1,\n  "uses": {}\n}\n')
})
