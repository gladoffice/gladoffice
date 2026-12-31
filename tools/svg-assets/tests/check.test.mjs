// SPDX-License-Identifier: Apache-2.0
// docs/spec/svg-asset-library.md, Acceptance.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test, after } from 'node:test'
import { collectAssets, formatReport, verdict } from '../check.mjs'
import { applyMatrix, shapePoints } from '../lib/geometry.mjs'
import { poseMatrices, poseValues, posedSvg, posesFor } from '../lib/pose.mjs'
import { RIGS, checkAsset } from '../lib/rules.mjs'
import { lightness } from '../lib/craft.mjs'
import { lowest } from '../lib/joints.mjs'
import { parsePartSpec, partMatrices, partSvg } from '../lib/parts.mjs'

const tempDirs = []
after(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const PERSON_FILE = 'people-walker-jacket-flat-cut.svg'
const PERSON = readFileSync(new URL(`./fixtures/${PERSON_FILE}`, import.meta.url), 'utf8')
const DOG_FILE = 'animals-dog-trot-flat-cut.svg'
const DOG = readFileSync(new URL(`./fixtures/${DOG_FILE}`, import.meta.url), 'utf8')
const metaOf = (svg) => JSON.parse(/<gladoffice:asset[^>]*>(.*?)<\/gladoffice:asset>/s.exec(svg)[1])
/** The person with its metadata changed by `edit`. */
function withMeta(edit, svg = PERSON) {
  const meta = metaOf(svg)
  edit(meta)
  return svg.replace(
    /(<gladoffice:asset[^>]*>).*?(<\/gladoffice:asset>)/s,
    (_, a, b) => `${a}${JSON.stringify(meta)}${b}`,
  )
}
const rules = (result) => result.errors.map((e) => e.rule)

const SWATCHES = [
  { id: 'primary', color: '#2F6B57' },
  { id: 'secondary', color: '#ADB7D6' },
  { id: 'accent', color: '#E47869' },
  { id: 'outline', color: '#183E37' },
]
function asset({
  id,
  style = 'flat-cut',
  category = 'objects',
  rig = 'none',
  bones = {},
  body,
  size = { class: 'door', height: 2100 },
  ground = null,
  view = 'side',
  swatches = SWATCHES,
  w = 1000,
  h = 1000,
}) {
  const meta = {
    format: 'glad-svg-asset',
    schema: 1,
    id,
    name: 'Test asset',
    tags: ['test', 'asset', 'sample'],
    category,
    style,
    view,
    rig,
    ground,
    size,
    swatches,
    bones,
    poses: {},
    author: 'Test',
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">${JSON.stringify(meta)}</gladoffice:asset></metadata>${body}</svg>`
}
const DOOR_BODY =
  '<rect x="20" y="20" width="960" height="960" fill="#ADB7D6" data-gladoffice-swatch="secondary"/>' +
  '<g data-gladoffice-bone="door"><rect x="100" y="100" width="400" height="860" fill="#2F6B57" data-gladoffice-swatch="primary"/>' +
  '<circle cx="450" cy="520" r="20" fill="#E47869" data-gladoffice-swatch="accent"/></g>' +
  '<line x1="20" y1="980" x2="980" y2="980" stroke="#183E37" stroke-width="8" data-gladoffice-swatch="outline"/>'
const DOOR = asset({
  id: 'objects-door-flat-cut',
  rig: 'parts',
  bones: { door: { parent: null, pivot: [100, 530], hint: 'scaleX 1..0.2' } },
  body: DOOR_BODY,
})

test('a valid flat-cut humanoid asset passes', () => {
  const r = checkAsset(PERSON, PERSON_FILE)
  assert.deepEqual(r.errors, [])
  assert.equal(r.id, 'people-walker-jacket-flat-cut')
})

test('the Astra pilot person, re-rigged to humanoid-v1, passes', () => {
  assert.notEqual(verdict(checkAsset(PERSON, PERSON_FILE)), 'FAIL')
})

test('the trotting dog, re-rigged to quadruped-v1, passes', () => {
  const result = checkAsset(DOG, DOG_FILE)
  assert.deepEqual(result.errors, [])
  // Drawn before the asset-craft study: only its construction warnings.
  const craft = ['contact', 'bend-side', 'limb-order', 'joint-disc']
  assert.deepEqual(
    result.warnings.filter((w) => !craft.includes(w.rule)),
    [],
  )
})

test('a valid parts asset and a still pass', () => {
  assert.deepEqual(checkAsset(DOOR, 'objects-door-flat-cut.svg').errors, [])
  const still = asset({
    id: 'symbols-heart-flat-cut',
    category: 'symbols',
    view: 'icon',
    size: null,
    body: DOOR_BODY.replace(/<g [^>]*>|<\/g>/g, ''),
  })
  assert.deepEqual(checkAsset(still, 'symbols-heart-flat-cut.svg').errors, [])
})

test('a file without metadata fails with the rule name', () => {
  const r = checkAsset(PERSON.replace(/<metadata>.*?<\/metadata>/s, ''), PERSON_FILE)
  assert.ok(rules(r).includes('metadata'))
  assert.equal(verdict(r), 'FAIL')
})

test('metadata without the format name and schema 1 fails, and so does the old top-down view', () => {
  const old = withMeta((m) => {
    m.format = 1
    delete m.schema
  })
  assert.ok(rules(checkAsset(old, PERSON_FILE)).includes('metadata'))
  const topDown = withMeta((m) => {
    m.view = 'top-down'
  })
  assert.ok(rules(checkAsset(topDown, PERSON_FILE)).includes('view'))
})

test('forbidden elements, attributes, transforms and external references fail', () => {
  const add = (markup) =>
    rules(checkAsset(DOOR.replace('</svg>', `${markup}</svg>`), 'objects-door-flat-cut.svg'))
  assert.ok(add('<text x="1" y="1">Hi</text>').includes('element'))
  assert.ok(
    add(
      '<rect x="1" y="1" width="2" height="2" fill="#2F6B57" data-gladoffice-swatch="primary" transform="rotate(4)"/>',
    ).includes('transform'),
  )
  assert.ok(
    add(
      '<rect x="1" y="1" width="2" height="2" fill="#2F6B57" data-gladoffice-swatch="primary" style="opacity:.5"/>',
    ).includes('attribute'),
  )
  assert.ok(
    add(
      '<rect x="1" y="1" width="2" height="2" fill="url(https://example.com/x.svg#a)"/>',
    ).includes('reference'),
  )
  assert.ok(add('<image href="x.png"/>').includes('element'))
  assert.ok(
    add('<path d="M1.25 1 L2 2 Z" fill="#2F6B57" data-gladoffice-swatch="primary"/>').includes(
      'decimals',
    ),
  )
})

test('a colour without its swatch, or different from it, fails', () => {
  const file = 'objects-door-flat-cut.svg'
  assert.ok(
    rules(checkAsset(DOOR.replace(' data-gladoffice-swatch="accent"', ''), file)).includes(
      'swatch',
    ),
  )
  assert.ok(
    rules(
      checkAsset(
        DOOR.replace(
          '#E47869" data-gladoffice-swatch="accent"',
          '#FF0000" data-gladoffice-swatch="accent"',
        ),
        file,
      ),
    ).includes('swatch'),
  )
  assert.ok(
    rules(
      checkAsset(
        DOOR.replace('data-gladoffice-swatch="accent"', 'data-gladoffice-swatch="gold"'),
        file,
      ),
    ).includes('swatch'),
  )
})

test('fewer than four or more than six swatches fail, and mono-line takes two to four', () => {
  const few = withMeta((m) => m.swatches.splice(3))
  assert.ok(rules(checkAsset(few, PERSON_FILE)).includes('swatches'))
  const many = withMeta((m) => m.swatches.push({ id: 'metal', color: '#999999' }))
  assert.ok(rules(checkAsset(many, PERSON_FILE)).includes('swatches'))
  const body =
    '<path d="M20 20 L980 980" fill="none" stroke="#183E37" stroke-width="8" data-gladoffice-swatch="outline"/><circle cx="500" cy="500" r="100" fill="#E47869" data-gladoffice-swatch="accent"/>'
  const two = [SWATCHES[3], SWATCHES[2]]
  const mono = (swatches) =>
    checkAsset(
      asset({
        id: 'symbols-dot-mono-line',
        category: 'symbols',
        style: 'mono-line',
        view: 'icon',
        size: null,
        swatches,
        body,
      }),
      'symbols-dot-mono-line.svg',
    )
  assert.deepEqual(mono(two).errors, [])
  assert.ok(rules(mono([SWATCHES[3]])).includes('swatches'))
})

test('a nested bone group and an unknown bone fail', () => {
  const nested = PERSON.replace(
    '<g data-gladoffice-bone="shin-l">',
    '<g data-gladoffice-bone="thigh-l"><g data-gladoffice-bone="shin-l">',
  ).replace(/(<g data-gladoffice-bone="shin-l">[\s\S]*?<\/g>)/, '$1</g>')
  assert.ok(rules(checkAsset(nested, PERSON_FILE)).includes('bone-group'))
  const unknown = PERSON.replace('data-gladoffice-bone="neck"', 'data-gladoffice-bone="tail"')
  assert.ok(rules(checkAsset(unknown, PERSON_FILE)).includes('bone-group'))
})

test('a missing required bone or a wrong parent fails', () => {
  assert.ok(
    rules(
      checkAsset(
        withMeta((m) => delete m.bones.spine),
        PERSON_FILE,
      ),
    ).includes('bones'),
  )
  assert.ok(
    rules(
      checkAsset(
        withMeta((m) => (m.bones['shin-l'].parent = 'hips')),
        PERSON_FILE,
      ),
    ).includes('bones'),
  )
  assert.ok(
    rules(
      checkAsset(
        withMeta(
          (m) => (m.bones['x-scarf'] = { parent: 'tail', pivot: [500, 300], tip: [520, 330] }),
        ),
        PERSON_FILE,
      ),
    ).includes('bones'),
  )
})

test('a limb drawn far from its setup direction fails', () => {
  const r = checkAsset(
    withMeta((m) => (m.bones['foot-r'].tip = [525, 990])),
    PERSON_FILE,
  )
  assert.ok(r.errors.some((e) => e.rule === 'setup' && e.message.startsWith('foot-r')))
})

test('a pivot outside its parts fails', () => {
  const r = checkAsset(
    withMeta((m) => (m.bones['forearm-l'].pivot = [900, 421])),
    PERSON_FILE,
  )
  assert.ok(r.errors.some((e) => e.rule === 'pivot' && e.message.includes('forearm-l')))
})

test('a size outside the scale class fails', () => {
  assert.ok(
    rules(
      checkAsset(
        withMeta((m) => (m.size.height = 3000)),
        PERSON_FILE,
      ),
    ).includes('size'),
  )
  assert.ok(
    rules(
      checkAsset(
        withMeta((m) => (m.size.class = 'hobbit')),
        PERSON_FILE,
      ),
    ).includes('size'),
  )
})

test('a creature taller than 6 m has a scale class of its own', () => {
  const sized = (size) =>
    rules(
      checkAsset(
        withMeta((m) => (m.size = size)),
        PERSON_FILE,
      ),
    ).includes('size')
  assert.ok(!sized({ class: 'creature-giant', height: 12000 }))
  assert.ok(sized({ class: 'creature-large', height: 12000 }))
})

test('a humanoid not drawn at 2 mm per unit fails', () => {
  assert.ok(
    rules(
      checkAsset(
        withMeta((m) => (m.size.height = 1900)),
        PERSON_FILE,
      ),
    ).includes('scale'),
  )
})

test('mono-line with two stroke widths fails', () => {
  const body =
    '<path d="M20 20 L980 980" fill="none" stroke="#183E37" stroke-width="8" data-gladoffice-swatch="outline"/><path d="M20 980 L980 20" fill="none" stroke="#183E37" stroke-width="4" data-gladoffice-swatch="outline"/>'
  const r = checkAsset(
    asset({
      id: 'symbols-cross-mono-line',
      category: 'symbols',
      style: 'mono-line',
      view: 'icon',
      size: null,
      body,
    }),
    'symbols-cross-mono-line.svg',
  )
  assert.ok(r.errors.some((e) => e.rule === 'style' && e.message.includes('one stroke width')))
})

test('gradients outside shaded-game fail', () => {
  const defs =
    '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="1000"><stop offset="0" stop-color="#2F6B57" data-gladoffice-swatch="primary"/><stop offset="1" stop-color="#ADB7D6" data-gladoffice-swatch="secondary"/></linearGradient></defs>'
  const body = `${defs}<rect x="20" y="20" width="960" height="960" fill="url(#g)"/>`
  const flat = checkAsset(
    asset({ id: 'symbols-tile-flat-cut', category: 'symbols', view: 'icon', size: null, body }),
    'symbols-tile-flat-cut.svg',
  )
  assert.ok(flat.errors.some((e) => e.rule === 'style' && e.message.includes('gradients')))
  const shaded = checkAsset(
    asset({
      id: 'symbols-tile-shaded-game',
      category: 'symbols',
      style: 'shaded-game',
      view: 'icon',
      size: null,
      body:
        body +
        '<circle cx="500" cy="500" r="40" fill="#E47869" data-gladoffice-swatch="accent"/><circle cx="500" cy="500" r="20" fill="#183E37" data-gladoffice-swatch="outline"/>',
    }),
    'symbols-tile-shaded-game.svg',
  )
  assert.deepEqual(shaded.errors, [])
})

test('a file over its size limit fails', () => {
  const big = DOOR.replace(
    '</svg>',
    `${'<circle cx="500" cy="500" r="10" fill="#E47869" data-gladoffice-swatch="accent"/>'.repeat(600)}</svg>`,
  )
  assert.ok(rules(checkAsset(big, 'objects-door-flat-cut.svg')).includes('size'))
})

// The set styles (section 4, Set styles): the look of an outside CC0 set, re-cut for the rigs.
const SET_STYLES = ['humaaans', 'open-peeps', 'kenney-toon', 'kenney-shape']
/** `text` (an asset named `file`) as the same drawing in `style`: its id and file name follow. */
function inStyle(text, file, style) {
  const old = metaOf(text)
  const id = old.id.replace(new RegExp(`-${old.style}$`), `-${style}`)
  return {
    file: `${id}.svg`,
    text: withMeta((m) => Object.assign(m, { id, style }), text),
  }
}

test('the four set styles are styles: a person in each passes', () => {
  for (const style of SET_STYLES) {
    const { text, file } = inStyle(PERSON, PERSON_FILE, style)
    assert.deepEqual(checkAsset(text, file).errors, [], style)
  }
  const { text, file } = inStyle(PERSON, PERSON_FILE, 'blush-people')
  assert.ok(rules(checkAsset(text, file)).includes('style'))
})

test("humaaans and open-peeps follow flat-cut's outline and gradient rules; the Kenney set styles allow linear gradients", () => {
  const defs =
    '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="1000"><stop offset="0" stop-color="#2F6B57" data-gladoffice-swatch="primary"/><stop offset="1" stop-color="#ADB7D6" data-gladoffice-swatch="secondary"/></linearGradient></defs>'
  const shaded = `${defs}<rect x="20" y="20" width="960" height="960" fill="url(#g)"/><circle cx="500" cy="500" r="40" fill="#E47869" data-gladoffice-swatch="accent"/><circle cx="500" cy="500" r="20" fill="#183E37" data-gladoffice-swatch="outline"/>`
  const outlined =
    '<rect x="20" y="20" width="960" height="960" fill="#ADB7D6" stroke="#183E37" stroke-width="8" data-gladoffice-swatch="secondary"/><circle cx="500" cy="500" r="40" fill="#E47869" data-gladoffice-swatch="accent"/><circle cx="500" cy="500" r="20" fill="#2F6B57" data-gladoffice-swatch="primary"/>'
  const tile = (style, body) =>
    checkAsset(
      asset({
        id: `symbols-tile-${style}`,
        category: 'symbols',
        style,
        view: 'icon',
        size: null,
        body,
      }),
      `symbols-tile-${style}.svg`,
    )
  const styleErrors = (r) => r.errors.filter((e) => e.rule === 'style').map((e) => e.message)
  for (const style of ['humaaans', 'open-peeps']) {
    assert.ok(
      styleErrors(tile(style, shaded)).some((m) => m.includes('gradients')),
      style,
    )
    assert.ok(
      styleErrors(tile(style, outlined)).some((m) => m.includes('no outlines')),
      style,
    )
  }
  for (const style of ['kenney-toon', 'kenney-shape']) {
    assert.deepEqual(styleErrors(tile(style, shaded)), [], style)
    assert.deepEqual(styleErrors(tile(style, outlined)), [], style)
  }
})

test('the set styles skip the proportion rows and the hand and shoulder rules', () => {
  // The long-armed presenter warns on its landmarks, hands and shoulders as mono-line.
  const name = 'people-presenter-mono-line.svg'
  const presenter = readFileSync(new URL(`./fixtures/long-armed/${name}`, import.meta.url), 'utf8')
  const own = [
    'landmarks',
    'wrist-crotch',
    'arm-frame',
    'hand-size',
    'hand-hang',
    'shoulder-width',
    'proportions',
  ]
  const found = (r) => r.warnings.map((w) => w.rule).filter((rule) => own.includes(rule))
  assert.ok(found(checkAsset(presenter, name)).length, 'mono-line measures its own style')
  for (const style of SET_STYLES) {
    const { text, file } = inStyle(presenter, name, style)
    assert.deepEqual(found(checkAsset(text, file)), [], style)
  }
})

test("the set styles' size limits: 40 KB for humaaans, 80 KB for the other three", () => {
  const pad = (text, bytes) =>
    text.replace('</svg>', `<!--${'x'.repeat(bytes - Buffer.byteLength(text) - 7)}--></svg>`)
  for (const [style, limit] of [
    ['humaaans', 40960],
    ['open-peeps', 81920],
    ['kenney-toon', 81920],
    ['kenney-shape', 81920],
  ]) {
    const { text, file } = inStyle(PERSON, PERSON_FILE, style)
    assert.ok(!rules(checkAsset(pad(text, limit), file)).includes('size'), `${style} at the limit`)
    assert.ok(rules(checkAsset(pad(text, limit + 1), file)).includes('size'), `${style} over it`)
  }
})

test('the gradient set styles skip the skin rules', () => {
  const name = 'people-backpacker-flat-cut.svg'
  const backpacker = readFileSync(new URL(`./fixtures/skin/${name}`, import.meta.url), 'utf8')
  const skinRules = (text, file) =>
    checkAsset(text, file)
      .warnings.filter((w) => w.rule.startsWith('skin-'))
      .map((w) => w.rule)
  for (const style of ['humaaans', 'open-peeps']) {
    const { text, file } = inStyle(backpacker, name, style)
    assert.ok(skinRules(text, file).includes('skin-blob'), style)
  }
  for (const style of ['kenney-toon', 'kenney-shape']) {
    const { text, file } = inStyle(backpacker, name, style)
    assert.deepEqual(skinRules(text, file), [], style)
  }
})

test("the set styles skip far-tone and skin-consistency: the source's colours are authoritative", () => {
  // the person with its far and near limbs swapped warns far-tone in flat-cut
  const swapped = PERSON.replace(/-([lr])"/g, (_, s) => (s === 'l' ? '-r"' : '-l"'))
  assert.ok(checkAsset(swapped, PERSON_FILE).warnings.some((w) => w.rule === 'far-tone'))
  const name = 'people-backpacker-flat-cut.svg'
  const backpacker = readFileSync(new URL(`./fixtures/skin/${name}`, import.meta.url), 'utf8')
  assert.ok(checkAsset(backpacker, name).warnings.some((w) => w.rule === 'skin-consistency'))
  for (const style of SET_STYLES) {
    for (const [text, file] of [
      [swapped, PERSON_FILE],
      [backpacker, name],
    ]) {
      const set = inStyle(text, file, style)
      const found = checkAsset(set.text, set.file).warnings.map((w) => w.rule)
      assert.ok(!found.includes('far-tone') && !found.includes('skin-consistency'), style)
    }
  }
})

test('posing an asset rotates each bone group about its pivot down the chain', () => {
  const meta = metaOf(PERSON)
  const values = { 'thigh-r': -30, 'shin-r': 20 }
  const m = poseMatrices(meta, values)
  // The thigh's own pivot stays put; the knee swings forward (+x) about the hip.
  const hip = meta.bones['thigh-r'].pivot
  assert.deepEqual(applyMatrix(m['thigh-r'], ...hip).map(Math.round), hip)
  const knee = meta.bones['shin-r'].pivot
  const movedKnee = applyMatrix(m['thigh-r'], ...knee)
  assert.ok(movedKnee[0] > knee[0] + 50)
  // The shin carries the thigh's turn too: its pivot lands where the thigh put it.
  assert.deepEqual(applyMatrix(m['shin-r'], ...knee).map(Math.round), movedKnee.map(Math.round))
  assert.equal(m['thigh-l'][0], 1)
  const posed = posedSvg(PERSON, meta, 'walk-contact')
  assert.match(posed, /data-gladoffice-bone="thigh-r" transform="matrix\(/)
  assert.equal(
    poseValues(meta, 'walk-contact')['hips.y'],
    RIGS['humanoid-v1'].poses['walk-contact']['hips.y'],
  )
})

test('a pose whose views leave out the asset view is refused', () => {
  // A front-view figure posed with side-view walk keys shows false crossed legs (joint audit,
  // 2026-11-19): poseValues, posedSvg and check.mjs --pose refuse it with a clear error.
  const front = withMeta((m) => {
    m.view = 'front'
    m.poses = { wave: {} }
  })
  const meta = metaOf(front)
  assert.throws(() => poseValues(meta, 'walk-contact'), /walk-contact is not for the front view/)
  assert.throws(() => posedSvg(front, meta, 'walk-passing'), /not for the front view/)
  assert.match(posedSvg(front, meta, 'wave'), /data-gladoffice-bone="upper-arm-r" transform=/)
  const dir = tempDir('svg-pose-views-')
  const file = join(dir, 'people-front-flat-cut.svg')
  const out = join(dir, 'posed.svg')
  writeFileSync(file, front)
  const cli = fileURLToPath(new URL('../check.mjs', import.meta.url))
  const run = spawnSync(process.execPath, [cli, file, '--pose', 'walk-contact', '--out', out], {
    encoding: 'utf8',
  })
  assert.equal(run.status, 2)
  assert.match(run.stderr, /walk-contact is not for the front view of humanoid-v1/)
  assert.equal(existsSync(out), false)
})

test('posing helpers use only the poses an asset declares for its view', () => {
  // The side-view person ships the walk keys; a front view keeps only its view-valid ones,
  // and an asset that declares no pose gets none (no default walk-contact).
  const side = metaOf(PERSON)
  assert.deepEqual(posesFor(side), Object.keys(side.poses))
  const front = { ...side, view: 'front', poses: { wave: {}, 'walk-contact': {} } }
  assert.deepEqual(posesFor(front), ['wave'])
  assert.deepEqual(posesFor({ ...side, poses: undefined }), [])
})

test('what a strict XML parser refuses fails, and so does an outside style sheet', () => {
  const named = (name) => PERSON.replace(/"name":"[^"]*"/, () => `"name":"${name}"`)
  const inRoot = (text) => PERSON.replace('</svg>', () => `${text}</svg>`)
  for (const svg of [
    `<?xml version="1.0" encoding="UTF-8"?>\n${PERSON}\n`,
    named('Salt &amp; pepper &#38; &#x26; salt'),
  ])
    assert.deepEqual(checkAsset(svg, PERSON_FILE).errors, [])
  for (const svg of [
    named('Salt & pepper'),
    named('Salt&nbsp;pepper'),
    named('Salt &#0; pepper'),
    named('Salt \u0001 pepper'),
    named('Salt ]]> pepper'),
    PERSON.replace('viewBox="', 'viewBox="&'),
    PERSON.replace('viewBox="', 'viewBox="<'),
    PERSON.replace(/" (viewBox|width|height)=/, '"$1='),
    `${PERSON}text`,
    `${PERSON}<![CDATA[text]]>`,
    ` <?xml version="1.0"?>${PERSON}`,
    inRoot('<!-- a -- b -->'),
    inRoot('<a:b/>'),
    inRoot('</ g>'),
    `<?xml-stylesheet href="https://example.com/a.css"?>${PERSON}`,
    inRoot('<?php a ?>'),
  ])
    assert.deepEqual(rules(checkAsset(svg, PERSON_FILE)), ['xml'], svg.slice(0, 60))
})

test('the checkers exit with an error when they find no asset', () => {
  const empty = tempDir('svg-check-empty-')
  for (const tool of ['check.mjs', 'pixel/validate.mjs', 'pixel/seams.mjs']) {
    const path = fileURLToPath(new URL(`../${tool}`, import.meta.url))
    assert.equal(spawnSync(process.execPath, [path, empty]).status, 2, tool)
  }
})

test('a folder report lists every asset with its verdict', () => {
  const results = [checkAsset(PERSON, PERSON_FILE), checkAsset('<svg', 'broken.svg')]
  const report = formatReport(results)
  assert.match(report, /2 assets: 1 pass, 1 fail/)
  assert.match(report, /## people-walker-jacket-flat-cut: PASS/)
  assert.match(report, /## broken.svg: FAIL/)
})

test("a library folder's bundles are checked asset by asset", () => {
  // svg-asset-library.md, 14: the library keeps its assets in bundles, not .svg files
  const library = tempDir('svg-check-bundles-')
  mkdirSync(join(library, 'bundles'))
  writeFileSync(
    join(library, 'bundles', 'people--flat-cut.json'),
    JSON.stringify({ version: 1, assets: { 'people-walker-jacket-flat-cut': PERSON } }),
  )
  writeFileSync(join(library, 'index.json'), '{"format":"glad-svg-library","schema":1,"assets":[]}')
  writeFileSync(join(library, 'loose.svg'), DOG)
  const assets = collectAssets([library])
  assert.deepEqual(
    assets.map((a) => a.file),
    [join(library, 'bundles', 'people--flat-cut.json', PERSON_FILE), join(library, 'loose.svg')],
  )
  assert.equal(assets[0].text, PERSON)
  // the asset's file name is its id, as the id rule wants
  assert.equal(checkAsset(assets[0].text, assets[0].file).errors.length, 0)
})

test('the rig files are consistent: parents exist, no cycles, poses name known bones', () => {
  for (const rig of Object.values(RIGS)) {
    for (const [id, bone] of Object.entries(rig.bones)) {
      if (bone.parent !== null) assert.ok(rig.bones[bone.parent], `${rig.id}: ${id}'s parent`)
      if (bone.next)
        assert.equal(rig.bones[bone.next].parent, id, `${rig.id}: ${id}'s next is its child`)
      const seen = new Set()
      for (let p = id; p; p = rig.bones[p].parent) {
        assert.ok(!seen.has(p), `${rig.id}: cycle at ${id}`)
        seen.add(p)
      }
    }
    for (const ik of rig.ik)
      for (const b of ik.bones) assert.ok(rig.bones[b], `${rig.id}: ${ik.id}`)
    for (const [id, pose] of Object.entries(rig.poses)) {
      for (const key of [...Object.keys(pose.bones), ...Object.keys(pose.bonesFront ?? {})])
        assert.ok(rig.bones[key], `${rig.id} ${id}: ${key}`)
    }
  }
})

test('an outline that rings a limb joint fails as an exposed joint cap', () => {
  const knee = withMeta((m) => m).replace(
    '</svg>',
    '<g data-gladoffice-bone="shin-r"><circle cx="528" cy="735" r="26" fill="none" stroke="#183E37" stroke-width="4" data-gladoffice-swatch="primary.deep"/></g></svg>',
  )
  const r = checkAsset(knee, PERSON_FILE)
  assert.ok(r.errors.some((e) => e.rule === 'joint' && e.message.includes('shin-r')))
  assert.ok(!checkAsset(PERSON, PERSON_FILE).errors.some((e) => e.rule === 'joint'))
})

test('in a shipped pose nothing but a foot goes below the ground', () => {
  const kneeling = withMeta((m) => (m.poses['walk-passing'] = { 'thigh-l': -160, 'thigh-r': -160 }))
  const r = checkAsset(kneeling, PERSON_FILE)
  assert.ok(r.errors.some((e) => e.rule === 'pose-ground' && e.message.includes('walk-passing')))
  assert.ok(!checkAsset(PERSON, PERSON_FILE).errors.some((e) => e.rule === 'pose-ground'))
})

test('a posed preview stands on its lowest foot', () => {
  const r = checkAsset(PERSON, PERSON_FILE)
  const posed = posedSvg(PERSON, r.meta, 'walk-passing', r.shapes)
  const again = checkAsset(posed.replace(/ transform="matrix\([^)]*\)"/g, ''), PERSON_FILE)
  assert.ok(again.errors.length === 0)
  // The grounded preview's feet: the lowest posed point of a foot group sits on 940.
  const moved = /data-gladoffice-bone="foot-r" transform="matrix\(([^)]*)\)"/.exec(posed)
  assert.ok(moved, 'foot-r is transformed')
})

test('a gradient-filled shape may have an outline stroke', () => {
  const swatches = [...SWATCHES]
  const defs =
    '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="1000"><stop offset="0" stop-color="#2F6B57" data-gladoffice-swatch="primary"/><stop offset="1" stop-color="#ADB7D6" data-gladoffice-swatch="secondary"/></linearGradient></defs>'
  const body = `${defs}<rect x="20" y="20" width="960" height="960" fill="url(#g)" stroke="#183E37" stroke-width="8" data-gladoffice-swatch="primary"/><circle cx="500" cy="500" r="40" fill="#E47869" data-gladoffice-swatch="accent"/>`
  const r = checkAsset(
    asset({
      id: 'symbols-tile-shaded-game',
      category: 'symbols',
      style: 'shaded-game',
      view: 'icon',
      size: null,
      swatches,
      body,
    }),
    'symbols-tile-shaded-game.svg',
  )
  assert.deepEqual(r.errors, [])
})

test('a drawing that spans less than 80 % of its box on both axes fails', () => {
  const dots = (size) =>
    SWATCHES.map(
      (sw, i) =>
        `<circle cx="${100 + i * (size / 4)}" cy="${100 + i * (size / 4)}" r="40" fill="${sw.color}" data-gladoffice-swatch="${sw.id}"/>`,
    ).join('')
  const make = (size) =>
    checkAsset(
      asset({
        id: 'symbols-dots-flat-cut',
        category: 'symbols',
        view: 'icon',
        size: null,
        body: dots(size),
      }),
      'symbols-dots-flat-cut.svg',
    )
  assert.ok(make(400).errors.some((e) => e.rule === 'padding'))
  assert.ok(!make(1000).errors.some((e) => e.rule === 'padding'))
})

test('a long prop held in a hand warns unless it points down in setup and the walk poses', () => {
  const lance = withMeta(
    (m) => (m.bones['x-sword'] = { parent: 'hand-r', pivot: [540, 540], tip: [800, 560] }),
  )
  const r = checkAsset(lance, PERSON_FILE)
  assert.ok(r.warnings.some((w) => w.rule === 'held-prop' && w.message.includes('x-sword')))
  const down = withMeta(
    (m) => (m.bones['x-sword'] = { parent: 'hand-r', pivot: [540, 540], tip: [470, 800] }),
  )
  assert.ok(!checkAsset(down, PERSON_FILE).warnings.some((w) => w.rule === 'held-prop'))
  const knife = withMeta(
    (m) => (m.bones['x-knife'] = { parent: 'hand-r', pivot: [540, 540], tip: [545, 600] }),
  )
  assert.ok(!checkAsset(knife, PERSON_FILE).warnings.some((w) => w.rule === 'held-prop'))
})

test('shaded-game warns on a flat value spread', () => {
  const flat = [
    { id: 'primary', color: '#808080', tones: { shade: '#707070' } },
    { id: 'secondary', color: '#ADB7D6' },
    { id: 'accent', color: '#E47869' },
    { id: 'outline', color: '#183E37' },
  ]
  const body = `<rect x="20" y="20" width="960" height="960" fill="#808080" data-gladoffice-swatch="primary"/><circle cx="500" cy="500" r="40" fill="#707070" data-gladoffice-swatch="primary.shade"/><circle cx="300" cy="300" r="40" fill="#ADB7D6" data-gladoffice-swatch="secondary"/><circle cx="700" cy="700" r="40" fill="#E47869" data-gladoffice-swatch="accent"/>`
  const r = checkAsset(
    asset({
      id: 'symbols-tile-shaded-game',
      category: 'symbols',
      style: 'shaded-game',
      view: 'icon',
      size: null,
      swatches: flat,
      body,
    }),
    'symbols-tile-shaded-game.svg',
  )
  assert.ok(r.warnings.some((w) => w.rule === 'value-spread' && w.message.includes('primary')))
  assert.ok(!r.warnings.some((w) => w.rule === 'shaded-outline'))
})

/** A shaded-game tile whose swatches are the given `[id, base]` pairs, each used once. */
function materialTile(pairs, style = 'shaded-game', id = `symbols-tile-${style}`) {
  const swatches = pairs.map(([id, color]) => ({
    id,
    color,
    tones: { shade: '#101010', light: '#F0F0F0' },
  }))
  const body = pairs
    .map(
      ([id, color], i) =>
        `<circle cx="${150 + i * 200}" cy="500" r="60" fill="${color}" data-gladoffice-swatch="${id}"/>`,
    )
    .join('')
  return checkAsset(
    asset({
      id,
      category: 'symbols',
      style,
      view: 'icon',
      size: null,
      swatches,
      body,
    }),
    `${id}.svg`,
  )
}
const SKIN = ['skin', '#FFD9C0']
const CLOTH = ['cloth', '#27334D']
const LEATHER = ['leather', '#6E4A2E']
const METAL = ['metal', '#808080']

test('a shaded-game figure with skin, cloth, leather and metal all four fails (materials)', () => {
  const four = materialTile([SKIN, CLOTH, LEATHER, METAL])
  assert.ok(rules(four).includes('materials'))
  assert.match(four.errors.find((e) => e.rule === 'materials').message, /at most three/)
  // three of the four is allowed, whichever three, and so are other swatch ids beside them
  for (const three of [
    [SKIN, CLOTH, METAL],
    [SKIN, LEATHER, METAL],
    [CLOTH, LEATHER, METAL],
    [SKIN, CLOTH, LEATHER],
  ])
    assert.ok(!rules(materialTile(three)).includes('materials'))
  assert.ok(!rules(materialTile([SKIN, CLOTH, METAL, ['accent', '#E47869']])).includes('materials'))
  // the rule is shaded-game's: a flat-cut figure with all four is not measured
  assert.ok(!rules(materialTile([SKIN, CLOTH, LEATHER, METAL], 'flat-cut')).includes('materials'))
})

test('no library figure is exempt: the six former exceptions with all four materials fail (materials)', () => {
  for (const name of [
    'bard',
    'blacksmith',
    'duelist',
    'dwarf-warrior',
    'elder-king',
    'frost-giant',
  ]) {
    const four = materialTile(
      [SKIN, CLOTH, LEATHER, METAL],
      'shaded-game',
      `people-${name}-shaded-game`,
    )
    assert.ok(
      four.errors.some((e) => e.rule === 'materials'),
      name,
    )
    assert.ok(!four.warnings.some((w) => w.rule === 'materials'), name)
  }
})

test('the materials present on a shaded-game figure warn when two bases are under 30 L* apart (material-spread)', () => {
  const spread = (r) => r.warnings.filter((w) => w.rule === 'material-spread')
  // skin 88, metal 54, cloth 21 (L*): every pair is at least 30 apart
  const apart = materialTile([SKIN, CLOTH, METAL])
  assert.deepEqual(spread(apart), [])
  const gap = (a, b) => Math.abs(lightness(a[1]) - lightness(b[1]))
  assert.ok(gap(SKIN, METAL) >= 30 && gap(METAL, CLOTH) >= 30)
  // leather (35) beside cloth (21) reads as the same material; each present pair is judged
  assert.ok(gap(LEATHER, CLOTH) < 30)
  const close = spread(materialTile([SKIN, CLOTH, LEATHER]))
  assert.equal(close.length, 1)
  assert.match(close[0].message, /cloth/)
  assert.match(close[0].message, /leather/)
  assert.match(close[0].message, /30/)
  // a material that is absent has no pair: two materials 30 apart pass whatever the rest
  assert.deepEqual(spread(materialTile([SKIN, CLOTH, ['accent', '#E47869']])), [])
  // not measured in other styles
  assert.deepEqual(spread(materialTile([SKIN, CLOTH, LEATHER], 'flat-cut')), [])
  // four materials still get each pair judged (the error is added to the warnings)
  assert.ok(spread(materialTile([SKIN, CLOTH, LEATHER, METAL])).length >= 1)
})

test('a character-large or character-small humanoid fills the box instead of 2 mm per unit', () => {
  // The fixture person is 784 units tall: a giant must fill the box (at least 800).
  const giant = withMeta((m) => (m.size = { class: 'character-large', height: 3900 }))
  const scale = checkAsset(giant, PERSON_FILE).errors.filter((e) => e.rule === 'scale')
  assert.equal(scale.length, 1)
  assert.match(scale[0].message, /fills the box/)
  assert.doesNotMatch(scale[0].message, /2 mm per unit/)
  // A goblin of 1,050 mm drawn 784 units tall passes (at least 600).
  const goblin = withMeta((m) => (m.size = { class: 'character-small', height: 1050 }))
  assert.ok(!checkAsset(goblin, PERSON_FILE).errors.some((e) => e.rule === 'scale'))
})

test('a move between subpaths draws nothing, and Z draws the closing edge', () => {
  const path = (d) => shapePoints({ name: 'path', attrs: new Map([['d', d]]) })
  const two = path('M 0 0 L 10 0 M 20 0 L 30 0')
  assert.deepEqual(two.starts, [2])
  const closed = path('M 0 0 L 10 0 L 10 10 Z')
  assert.deepEqual(closed.at(-1), [0, 0])
  // Two side lines as one path with two subpaths do not ring a joint between them.
  const sides = withMeta((m) => m).replace(
    '</svg>',
    '<g data-gladoffice-bone="shin-r"><path d="M 508 700 L 508 770 M 548 700 L 548 770" fill="none" stroke="#183E37" stroke-width="4" data-gladoffice-swatch="primary.deep"/></g></svg>',
  )
  const r = checkAsset(sides, PERSON_FILE)
  assert.ok(
    ![...r.errors, ...r.warnings].some((p) => p.rule === 'joint' && p.message.includes('shin-r')),
  )
})

test('the joint-recipe references pass with no joint or held-prop problem', () => {
  for (const file of [
    'animals-cat-tabby-rounded-cartoon.svg',
    'people-goblin-scout-shaded-game.svg',
  ]) {
    const text = readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8')
    const r = checkAsset(text, file)
    assert.deepEqual(r.errors, [], file)
    assert.ok(!r.warnings.some((w) => w.rule === 'joint' || w.rule === 'held-prop'), file)
  }
})

const fixture = (file) => readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8')
const CAT_FILE = 'animals-cat-tabby-rounded-cartoon.svg'
const CAT = fixture(CAT_FILE)
const has = (problems, rule, text = '') =>
  problems.some((p) => p.rule === rule && p.message.includes(text))

test('a foot that floats above the ground in the setup pose fails (foot-ground)', () => {
  assert.ok(!has(checkAsset(PERSON, PERSON_FILE).errors, 'foot-ground'))
  const sole = /\n\s*<path d="M 414 927 L 513 927[^>]*\/>/
  assert.match(PERSON, sole)
  const r = checkAsset(PERSON.replace(sole, ''), PERSON_FILE)
  assert.ok(has(r.errors, 'foot-ground', 'foot-l'))
})

test('every standard pose lists its contact feet, and a contact foot off the ground warns (contact)', () => {
  for (const rig of Object.values(RIGS))
    for (const [id, pose] of Object.entries(rig.poses)) {
      assert.ok(Array.isArray(pose.contact), `${rig.id} ${id}: contact`)
      for (const foot of pose.contact)
        assert.match(foot, /^(foot|paw-front|paw-hind)-[lr]$/, `${rig.id} ${id}`)
    }
  // The cat master ships values for its own legs in both trot poses: every contact paw down.
  const cat = checkAsset(CAT, CAT_FILE)
  assert.ok(!has(cat.warnings, 'contact', 'trot-reach'))
  assert.ok(!has(cat.warnings, 'contact', 'trot-passing'))
  const standard = withMeta((m) => (m.poses['trot-reach'] = {}), CAT)
  assert.ok(has(checkAsset(standard, CAT_FILE).warnings, 'contact', 'in trot-reach'))
})

test('a knee drawn bent backwards fails, a knee bent forward passes (bend-side)', () => {
  const knee = (x) =>
    checkAsset(
      withMeta((m) => (m.bones['shin-r'].pivot = [x, 735])),
      PERSON_FILE,
    )
  assert.ok(has(knee(470).errors, 'bend-side', 'shin-r'))
  assert.ok(!has([...knee(560).errors, ...knee(560).warnings], 'bend-side'))
  // A quadruped's hind leg drawn the cartoon way only warns.
  assert.ok(has(checkAsset(DOG, DOG_FILE).warnings, 'bend-side', 'lower-hind'))
})

test('a leg longer than the hip is high warns (leg-fit)', () => {
  assert.ok(!has(checkAsset(PERSON, PERSON_FILE).warnings, 'leg-fit'))
  const bent = withMeta((m) => (m.bones['shin-r'].pivot = [600, 735]))
  assert.ok(has(checkAsset(bent, PERSON_FILE).warnings, 'leg-fit', 'right leg'))
})

test('a limb child drawn after its parent warns (limb-order)', () => {
  assert.ok(has(checkAsset(PERSON, PERSON_FILE).warnings, 'limb-order', 'shin-r'))
  assert.ok(!has(checkAsset(CAT, CAT_FILE).warnings, 'limb-order'))
})

test('a knee whose parent stops short of the pivot fails (joint-disc)', () => {
  assert.ok(!has(checkAsset(PERSON, PERSON_FILE).errors, 'joint-disc'))
  const short = PERSON.replace(
    'L 556 728 Q 559 750 541 761 Q 521 770 506 753 Q 498 744 498 731 Z',
    'L 554 700 L 500 700 Z',
  )
  assert.notEqual(short, PERSON)
  assert.ok(has(checkAsset(short, PERSON_FILE).errors, 'joint-disc', 'shin-r'))
})

test('a gradient shared by two bones fails (gradient-scope)', () => {
  const shaded = (bones) =>
    checkAsset(
      withMeta((m) => (m.style = 'shaded-game'))
        .replace(
          /(<g data-gladoffice-bone="(thigh-r|shin-r)">\s*<path [^>]*?)fill="#ADB7D6"/g,
          (whole, head, bone) => (bones.includes(bone) ? `${head}fill="url(#leg)"` : whole),
        )
        .replace(
          '<g data-gladoffice-bone="thigh-l">',
          '<defs><linearGradient id="leg" gradientUnits="userSpaceOnUse" x1="490" y1="0" x2="560" y2="0"><stop offset="0" stop-color="#ADB7D6" data-gladoffice-swatch="secondary"/><stop offset="1" stop-color="#72849A" data-gladoffice-swatch="secondary.shade"/></linearGradient></defs><g data-gladoffice-bone="thigh-l">',
        ),
      PERSON_FILE,
    )
  assert.ok(has(shaded(['thigh-r', 'shin-r']).errors, 'gradient-scope', 'leg'))
  assert.ok(!has(shaded(['thigh-r']).errors, 'gradient-scope'))
})

test('a held prop whose grip is outside the hand warns (prop-grip)', () => {
  const prop = (pivot) =>
    checkAsset(
      withMeta((m) => (m.bones['x-cup'] = { parent: 'hand-r', pivot, tip: [pivot[0], 580] })),
      PERSON_FILE,
    ).warnings
  assert.ok(!has(prop([540, 530]), 'prop-grip'))
  assert.ok(has(prop([575, 530]), 'prop-grip', 'x-cup'))
})

test('a shade tone lighter than its base warns, in perceived lightness (tone-ramp)', () => {
  // Yellow light on a coral base is lighter to the eye though not in HSL.
  assert.ok(lightness('#E8B74C') > lightness('#E47869'))
  assert.ok(!has(checkAsset(PERSON, PERSON_FILE).warnings, 'tone-ramp'))
  const light = withMeta((m) => (m.swatches[0].tones.shade = '#F6D8C4'))
  assert.ok(has(checkAsset(light, PERSON_FILE).warnings, 'tone-ramp', 'skin.shade'))
})

test('far limbs no darker than the near ones warn in a side view (far-tone)', () => {
  assert.ok(!has(checkAsset(PERSON, PERSON_FILE).warnings, 'far-tone'))
  const swapped = PERSON.replace(/-([lr])"/g, (_, s) => (s === 'l' ? '-r"' : '-l"'))
  assert.ok(has(checkAsset(swapped, PERSON_FILE).warnings, 'far-tone'))
})

test('a joint hidden at rest but open at the range extremes warns (rom-sweep)', () => {
  assert.ok(!has(checkAsset(PERSON, PERSON_FILE).warnings, 'rom-sweep'))
  // A knee outline hidden under a long coat at rest; the sweep lifts the knee out of it.
  const ring = PERSON.replace(
    '</svg>',
    '<g data-gladoffice-bone="shin-r"><circle cx="528" cy="735" r="34" fill="none" stroke="#183E37" stroke-width="4" data-gladoffice-swatch="primary.deep"/></g><g data-gladoffice-bone="hips"><rect x="440" y="600" width="150" height="200" fill="#ADB7D6" data-gladoffice-swatch="secondary"/></g></svg>',
  )
  const r = checkAsset(ring, PERSON_FILE)
  assert.ok(!has([...r.errors, ...r.warnings], 'joint', 'shin-r'))
  assert.ok(has(r.warnings, 'rom-sweep', 'in sweep, the outline shows'))
  assert.match(posedSvg(PERSON, r.meta, 'sweep', r.shapes), /bone="shin-r" transform="matrix/)
})

test('landmarks: the long-armed presenter has short legs, not long arms', () => {
  // GUIDE-v2: the presenters' arms were about right; the crotch and fingertips sat low.
  const file = 'people-presenter-mono-line.svg'
  const text = readFileSync(new URL(`./fixtures/long-armed/${file}`, import.meta.url), 'utf8')
  const r = checkAsset(text, file)
  const landmarks = r.warnings.find((w) => w.rule === 'landmarks')
  assert.ok(landmarks, 'landmarks warns')
  assert.match(landmarks.message, /fingertip/)
  assert.ok(!r.warnings.some((w) => w.rule === 'arm-frame'), 'the arm itself fits its frame')
})

test('a straight horizontal arm in a shipped pose warns stiff-arm', () => {
  const stiff = withMeta((m) => (m.poses['walk-passing'] = { 'upper-arm-r': -79, 'forearm-r': 0 }))
  const r = checkAsset(stiff, PERSON_FILE)
  assert.ok(r.warnings.some((w) => w.rule === 'stiff-arm' && w.message.includes('walk-passing')))
  assert.ok(!checkAsset(PERSON, PERSON_FILE).warnings.some((w) => w.rule === 'stiff-arm'))
})

test('hands that hang away from the body or shoulders too wide warn in a front view', () => {
  // The A/B presenter the owner judged long-armed (2026-11-17): splayed hands, wide shoulders.
  const file = 'people-presenter-mono-line.svg'
  const text = readFileSync(new URL(`./fixtures/long-armed/${file}`, import.meta.url), 'utf8')
  const r = checkAsset(text, file)
  assert.deepEqual(r.errors, [])
  assert.ok(r.warnings.some((w) => w.rule === 'hand-hang'))
  assert.ok(r.warnings.some((w) => w.rule === 'shoulder-width'))
  // The side-view person has no front-view hand or shoulder warning.
  const person = checkAsset(PERSON, PERSON_FILE)
  assert.ok(!person.warnings.some((w) => w.rule === 'hand-hang' || w.rule === 'shoulder-width'))
})

test('shaded-outline warns on a hard contour of dark strokes', () => {
  // The goblin was redrawn before the owner's no-outline verdict: it has a dark stroke contour.
  const file = 'people-goblin-scout-shaded-game.svg'
  const text = readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8')
  assert.ok(checkAsset(text, file).warnings.some((w) => w.rule === 'shaded-outline'))
  // Removing every stroke from it removes the warning.
  const bare = text.replace(/ stroke="#[0-9A-Fa-f]{6}"/g, '')
  assert.ok(!checkAsset(bare, file).warnings.some((w) => w.rule === 'shaded-outline'))
})

test('cartoon-outline warns when rounded-cartoon parts lose their dark outline', () => {
  // The approved cat master is fully outlined; without its strokes the outline is gone.
  const file = 'animals-cat-tabby-rounded-cartoon.svg'
  const text = readFileSync(new URL(`./fixtures/${file}`, import.meta.url), 'utf8')
  assert.ok(!checkAsset(text, file).warnings.some((w) => w.rule === 'cartoon-outline'))
  const bare = text.replace(/ stroke="#[0-9A-Fa-f]{6}"/g, '')
  assert.ok(checkAsset(bare, file).warnings.some((w) => w.rule === 'cartoon-outline'))
  // A flat ground shadow without a line is not a missing outline.
  const shadow = text.replace(
    /(<metadata>.*?<\/metadata>)/s,
    '$1<ellipse cx="500" cy="930" rx="300" ry="10" fill="#183E37" opacity="0.2" data-gladoffice-swatch="outline"/>',
  )
  assert.ok(!checkAsset(shadow, file).warnings.some((w) => w.rule === 'cartoon-outline'))
})

test('rounded-cartoon hands are 0.45–0.60 head heights from wrist to fingertip', () => {
  // Dot's P3 receptionist before and after its hand fix (owner, 2026-11-17).
  const file = 'people-receptionist-rounded-cartoon.svg'
  const read = (dir) =>
    readFileSync(new URL(`./fixtures/hands/${dir}/${file}`, import.meta.url), 'utf8')
  assert.ok(checkAsset(read('short'), file).warnings.some((w) => w.rule === 'hand-size'))
  assert.ok(!checkAsset(read('fixed'), file).warnings.some((w) => w.rule === 'hand-size'))
})

test('pose-ground checks each walk key and its mirror', () => {
  // Dot's P2-hands traveller: the pulled case clears the ground in the shipped keys but goes
  // through it when the walk plays the mirrored half (owner, 2026-11-17).
  const file = 'people-traveller-rounded-cartoon.svg'
  const text = readFileSync(new URL(`./fixtures/props/${file}`, import.meta.url), 'utf8')
  const ground = checkAsset(text, file).errors.filter((e) => e.rule === 'pose-ground')
  assert.ok(ground.some((e) => e.message.includes('walk-passing (mirrored)')))
  assert.ok(!ground.some((e) => /walk-\w+,/.test(e.message)))
})

test('cartoon-outline skips fill edges on the viewBox border (P4 layered scenes)', () => {
  // A full-bleed sky and hill band: the box border is where the layer is cut, not a part edge.
  const file = 'nature-sky-day-layer-back-rounded-cartoon.svg'
  const text = readFileSync(new URL(`./fixtures/layers/${file}`, import.meta.url), 'utf8')
  assert.deepEqual(checkAsset(text, file).warnings, [])
  // A part off the border (the clouds) still needs its line.
  const bare = text.replace(
    ' data-gladoffice-swatch="cloud" stroke="#2B2B3A" stroke-width="10"',
    ' data-gladoffice-swatch="cloud"',
  )
  assert.ok(checkAsset(bare, file).warnings.some((w) => w.rule === 'cartoon-outline'))
})

test('cartoon-outline counts a part filled in the outline colour as its own outline and skips soft parts', () => {
  // Owner, 2026-11-17: dark tyres, eyes and cords are their own line; light, steam and smoke stay soft.
  const read = (file) =>
    readFileSync(new URL(`./fixtures/outline/${file}`, import.meta.url), 'utf8')
  const outlined = (text, file) =>
    !checkAsset(text, file).warnings.some((w) => w.rule === 'cartoon-outline')
  const taxi = 'vehicles-taxi-rounded-cartoon.svg'
  assert.ok(outlined(read(taxi), taxi))
  // The same tyres in a light fill lose their line.
  assert.ok(
    !outlined(
      read(taxi).replaceAll(
        'fill="#2B2A45" data-gladoffice-swatch="outline"/>',
        'fill="#D8D8E0" data-gladoffice-swatch="outline"/>',
      ),
      taxi,
    ),
  )
  const teapot = 'objects-teapot-rounded-cartoon.svg'
  assert.ok(outlined(read(teapot), teapot))
  // A steam part under another bone name needs its line.
  assert.ok(
    !outlined(
      read(teapot)
        .replace('data-gladoffice-bone="steam"', 'data-gladoffice-bone="puff"')
        .replace(/"steam"/g, '"puff"'),
      teapot,
    ),
  )
})

test('skin-consistency and skin-blob flag a second skin and thumb patches', () => {
  // Dot's 6.2 A/B backpacker (owner, 2026-11-18): a far arm and neck far darker than the near
  // arm, and lighter thumb patches on both hands.
  const file = 'people-backpacker-flat-cut.svg'
  const text = readFileSync(new URL(`./fixtures/skin/${file}`, import.meta.url), 'utf8')
  const rules = (t) => checkAsset(t, file).warnings.map((w) => w.rule)
  assert.ok(rules(text).includes('skin-consistency'))
  assert.equal(rules(text).filter((r) => r === 'skin-blob').length, 2)
  // One step darker for the far side, in the same hue, reads as one skin.
  const oneSkin = text.replaceAll('#855741', '#A2694C').replaceAll('855741', 'A2694C')
  assert.ok(!rules(oneSkin).includes('skin-consistency'))
})

test('vehicle-view wants round wheels on one ground line', () => {
  const file = 'vehicles-taxi-rounded-cartoon.svg'
  const text = readFileSync(new URL(`./fixtures/outline/${file}`, import.meta.url), 'utf8')
  const view = (t) => checkAsset(t, file).warnings.some((w) => w.rule === 'vehicle-view')
  assert.ok(!view(text))
  // A front wheel seen in perspective: an upright ellipse standing higher.
  assert.ok(
    view(
      text.replace(
        '<circle cx="772" cy="547" r="94"',
        '<ellipse cx="772" cy="530" rx="70" ry="90"',
      ),
    ),
  )
  // A tyre drawn as a ring (outer and inner circle in one path, P4 bicycles) is round.
  const ring =
    '<path d="M 678 547 A 94 94 0 1 0 866 547 A 94 94 0 1 0 678 547 Z M 702 547 A 70 70 0 1 1 842 547 A 70 70 0 1 1 702 547 Z" fill-rule="evenodd"'
  assert.ok(!view(text.replace('<circle cx="772" cy="547" r="94"', ring)))
})

test("a vehicle's wheels stay planted when its body bounces or tilts in a part position", () => {
  const file = 'vehicles-taxi-rounded-cartoon.svg'
  const text = readFileSync(new URL(`./fixtures/outline/${file}`, import.meta.url), 'utf8')
  const meta = metaOf(text)
  const { shapes } = checkAsset(text, file)
  const hub = meta.bones['wheel-front'].pivot
  const wheelLow = (m) =>
    Math.max(...shapes.filter((s) => s.bone === 'wheel-front').map((s) => lowest(s, m)))
  const setupLow = wheelLow(partMatrices(meta, {})['wheel-front'])
  // A bounce lifts the body, not the wheels.
  const bounce = partMatrices(meta, { body: ['translateY', -12] })
  assert.deepEqual(applyMatrix(bounce.body, 500, 452), [500, 440])
  assert.deepEqual(applyMatrix(bounce['wheel-front'], ...hub), hub)
  // A tilt rocks the body over the wheels: they keep the ground line and follow along x.
  const tilt = partMatrices(meta, { body: ['rotate', 3] })
  assert.ok(Math.abs(wheelLow(tilt['wheel-front']) - setupLow) < 0.01)
  const [x, y] = applyMatrix(tilt['wheel-front'], ...hub)
  assert.equal(y, hub[1])
  assert.ok(Math.abs(x - applyMatrix(tilt.body, ...hub)[0]) < 0.01)
  // A drive carries them, and a wheel's own spin turns it about its hub.
  const drive = partMatrices(meta, { body: ['translateX', 10], 'wheel-front': ['rotate', 90] })
  assert.deepEqual(applyMatrix(drive['wheel-front'], ...hub).map(Math.round), [hub[0] + 10, hub[1]])
  assert.ok(Math.abs(wheelLow(drive['wheel-front']) - setupLow) < 0.5)
  // Outside vehicles the children follow their parent fully.
  const lamp = partMatrices({ ...meta, category: 'objects' }, { body: ['translateY', -12] })
  assert.deepEqual(applyMatrix(lamp['wheel-front'], ...hub), [hub[0], hub[1] - 12])
  // --part writes the position for review, as --pose does.
  const posed = partSvg(text, meta, { body: ['translateY', -12] })
  assert.match(posed, /data-gladoffice-bone="body" transform="matrix\(1 0 0 1 0 -12\)"/)
  assert.doesNotMatch(posed, /data-gladoffice-bone="wheel-front" transform/)
  assert.deepEqual(parsePartSpec('body=translateY:-12,wheel-front=rotate:90'), {
    body: ['translateY', -12],
    'wheel-front': ['rotate', 90],
  })
  assert.throws(() => parsePartSpec('body=wobble:3'))
  assert.throws(() => partMatrices(meta, { hood: ['rotate', 3] }))
})

const CHECK_MARK = (start, hint = 'draw-on 0..1 along the stroke', extra = '') =>
  withMeta(
    (m) => {
      if (start !== undefined) m.start = start
    },
    asset({
      id: 'symbols-check-mark-mono-line',
      style: 'mono-line',
      category: 'symbols',
      view: 'icon',
      size: null,
      rig: 'parts',
      swatches: [
        { id: 'outline', color: '#183E37' },
        { id: 'primary', color: '#2F6B57' },
      ],
      bones: { check: { parent: null, pivot: [100, 500], hint } },
      body:
        '<g data-gladoffice-bone="check"><circle cx="900" cy="150" r="30" fill="#2F6B57" data-gladoffice-swatch="primary"/>' +
        '<path d="M 100 500 L 400 820 L 900 150" fill="none" stroke="#183E37" stroke-width="24" stroke-linecap="round" data-gladoffice-swatch="outline"/></g>' +
        extra,
    }),
  )
const CHECK_FILE = 'symbols-check-mark-mono-line.svg'

test('the checker accepts the target line weight and rejects an over-heavy drawing', () => {
  const correct = CHECK_MARK(undefined)
  const heavy = correct.replace('stroke-width="24"', 'stroke-width="45"')
  assert.deepEqual(checkAsset(correct, CHECK_FILE).errors, [])
  const { errors } = checkAsset(heavy, CHECK_FILE)
  assert.deepEqual(
    errors.map((e) => e.rule),
    ['stroke-width'],
  )
  assert.match(errors[0].message, /45.*28/)
})

test('style caps apply to inherited widths, the viewBox and a moved part', () => {
  for (const [style, widths, limit] of [
    ['flat-cut', [14, 8, 4], 4],
    ['flat-cut', [14, 8], 8],
    ['flat-cut', [14], 14],
    ['rounded-cartoon', [20], 20],
    ['mono-line', [28], 28],
  ]) {
    const id = `objects-mark-${style}`
    const body = widths
      .map(
        (w, i) =>
          `<g stroke-width="${w}"><path d="M50 ${100 + i * 30} L950 300" fill="none" stroke="#183E37" data-gladoffice-swatch="outline"/></g>`,
      )
      .join('')
    const svg = asset({ id, style, body })
    assert.deepEqual(checkAsset(svg, id + '.svg').errors, [], style)
    const heavy = svg.replace(`stroke-width="${limit}"`, `stroke-width="${limit + 1}"`)
    assert.ok(rules(checkAsset(heavy, id + '.svg')).includes('stroke-width'), style)
  }
  const normalized = CHECK_MARK(undefined).replace(
    'viewBox="0 0 1000 1000"',
    'viewBox="0 0 800 600"',
  )
  assert.ok(rules(checkAsset(normalized, CHECK_FILE)).includes('stroke-width'))
  const posed = (matrix) =>
    checkAsset(
      CHECK_MARK(undefined).replace(
        'data-gladoffice-bone="check"',
        `data-gladoffice-bone="check" transform="matrix(${matrix})"`,
      ),
      CHECK_FILE,
      { partPosition: true },
    )
  assert.ok(rules(posed('1 0 1 1 0 0')).includes('stroke-width'))
  assert.ok(!rules(posed('0 -1 1 0 0 1000')).includes('stroke-width'))
})

test('a stroke that draws the object is exempt only on that unfilled shape', () => {
  const object =
    '<path data-gladoffice-stroke-object="neon-tube" d="M100 500 L500 500" fill="none" stroke="#183E37" stroke-width="60" data-gladoffice-swatch="outline"/>'
  const drawing = CHECK_MARK(undefined, 'draw-on 0..1', object)
  assert.deepEqual(checkAsset(drawing, CHECK_FILE).errors, [])
  assert.ok(
    rules(
      checkAsset(drawing.replace('stroke-width="24"', 'stroke-width="35"'), CHECK_FILE),
    ).includes('stroke-width'),
  )
  const filled = drawing.replace('L500 500" fill="none"', 'L500 500" fill="#183E37"')
  assert.ok(rules(checkAsset(filled, CHECK_FILE)).includes('stroke-width'))
})

test('start: "empty" is accepted only on a parts asset whose every part opens from nothing', () => {
  const check = (text) => checkAsset(text, CHECK_FILE)
  assert.deepEqual(check(CHECK_MARK(undefined)).errors, [])
  assert.deepEqual(check(CHECK_MARK('empty')).errors, [])
  assert.deepEqual(check(CHECK_MARK('empty')).warnings, [])
  for (const hint of ['scale 0..1 (pop)', 'opacity 1..0', 'fade in', 'scaleX 0..1 (draw on)'])
    assert.deepEqual(check(CHECK_MARK('empty', hint)).errors, [], hint)
  // A part that only moves, or a fill that grows, does not open from nothing.
  for (const hint of ['rotate -5..5', 'fill 0..1', 'scale 0.2..1', 'still'])
    assert.ok(rules(check(CHECK_MARK('empty', hint))).includes('start'), hint)
  // A shape outside the opening bones stays: the start is not blank.
  const stays =
    '<path d="M 60 900 L 940 900" fill="none" stroke="#183E37" stroke-width="24" data-gladoffice-swatch="outline"/>'
  assert.ok(rules(check(CHECK_MARK('empty', 'draw-on 0..1', stays))).includes('start'))
  assert.ok(rules(check(CHECK_MARK('blank'))).includes('start'))
  const still = withMeta((m) => {
    m.rig = 'none'
    m.bones = {}
  }, CHECK_MARK('empty')).replace(/<g [^>]*>|<\/g>/g, '')
  assert.ok(rules(check(still)).includes('start'))
})

test('a part position may be blank only when the asset declares start: "empty"', () => {
  const blank = (text) => text.replace(/<g data-gladoffice-bone="check">.*?<\/g>/s, '')
  const part = (text) => checkAsset(text, CHECK_FILE, { partPosition: true })
  // Declared: the blank start passes as a part position, with no warning.
  assert.deepEqual(part(blank(CHECK_MARK('empty'))).errors, [])
  assert.deepEqual(part(blank(CHECK_MARK('empty'))).warnings, [])
  // Not declared: the blank position fails as before.
  assert.deepEqual(rules(part(blank(CHECK_MARK(undefined)))).sort(), ['empty', 'style'])
  // The file itself (the setup) still has to show the drawing.
  assert.ok(rules(checkAsset(blank(CHECK_MARK('empty')), CHECK_FILE)).includes('empty'))
  // Nearly blank (a short first stroke) is accepted as a part position only when declared.
  const short = (text) => text.replace('M 100 500 L 400 820 L 900 150', 'M 100 500 L 160 564')
  const shortNoDot = (text) => short(text).replace(/<circle[^>]*\/>/, '')
  assert.deepEqual(part(shortNoDot(CHECK_MARK('empty'))).errors, [])
  assert.ok(rules(part(shortNoDot(CHECK_MARK(undefined)))).includes('padding'))
  // Every other rule still applies in a part position.
  const offBox = CHECK_MARK('empty').replace('L 900 150', 'L 1100 150')
  assert.ok(rules(part(offBox)).includes('bounds'))
})

const PLANE_FILE = 'vehicles-test-plane-flat-cut.svg'
/** A hand-made aircraft: a fuselage on a strut and wheel (its gear); `gearY` lifts the gear. */
const PLANE = ({
  gearHint = 'scaleY 1..0.1 (retract)',
  bodyHint = 'rotate -2..2',
  gearY = 0,
} = {}) =>
  asset({
    id: 'vehicles-test-plane-flat-cut',
    category: 'vehicles',
    rig: 'parts',
    ground: 600,
    size: { class: 'car', height: 1450 },
    w: 1000,
    h: 650,
    bones: {
      body: { parent: null, pivot: [500, 300], hint: bodyHint },
      'landing-gear': { parent: 'body', pivot: [500, 420], hint: gearHint },
    },
    body:
      '<g data-gladoffice-bone="body"><rect x="40" y="200" width="920" height="220" rx="100" fill="#2F6B57" data-gladoffice-swatch="primary"/>' +
      '<rect x="300" y="150" width="120" height="60" fill="#E47869" data-gladoffice-swatch="accent"/></g>' +
      `<g data-gladoffice-bone="landing-gear"><rect x="490" y="${410 - gearY}" width="20" height="130" fill="#ADB7D6" data-gladoffice-swatch="secondary"/>` +
      `<circle cx="500" cy="${550 - gearY}" r="50" fill="#183E37" data-gladoffice-swatch="outline"/></g>`,
  })

test('an aircraft may leave the ground only in a part position its hints declare as take-off, flight or retract', () => {
  const errs = (text, options) => rules(checkAsset(text, PLANE_FILE, options))
  // At rest the gear stands on the ground line.
  assert.deepEqual(errs(PLANE()), [])
  // The gear retracted: a position of the declared bone is exempt from ground contact.
  const retracted = PLANE({ gearY: 120 })
  const position = { partPosition: true, moved: ['landing-gear'] }
  assert.deepEqual(errs(retracted, position), [])
  for (const hint of [
    'rotate 0..90 retract into bay',
    'translateY -40..0 (take-off)',
    'flight',
    'lift off',
  ])
    assert.deepEqual(errs(PLANE({ gearHint: hint, gearY: 120 }), position), [], hint)
  // Strict everywhere else: the setup, an undeclared bone, a hint without the words.
  assert.ok(errs(retracted).includes('ground'))
  assert.ok(errs(retracted, { partPosition: true }).includes('ground'))
  assert.ok(errs(retracted, { partPosition: true, moved: ['body'] }).includes('ground'))
  assert.ok(
    errs(PLANE({ gearHint: 'scaleY 1..0.1 (fold)', gearY: 120 }), position).includes('ground'),
  )
  const shelf = PLANE({ gearY: 120 })
    .replace('"category":"vehicles"', '"category":"objects"')
    .replaceAll('vehicles-test-plane', 'objects-test-plane')
  assert.ok(
    rules(checkAsset(shelf, 'objects-test-plane-flat-cut.svg', position)).includes('ground'),
  )
  // Posing: a taxi bounce plants the gear; a take-off carries it.
  const meta = (bodyHint) => metaOf(PLANE({ bodyHint }))
  const hub = [500, 420]
  const taxi = partMatrices(meta('translateY -8..0 (taxi)'), { body: ['translateY', -8] })
  assert.deepEqual(applyMatrix(taxi['landing-gear'], ...hub), hub)
  const takeOff = partMatrices(meta('translateY -40..0 (take-off)'), { body: ['translateY', -40] })
  assert.deepEqual(applyMatrix(takeOff['landing-gear'], ...hub), [500, 380])
})

const CRATE_FILE = 'objects-test-crate-flat-cut.svg'
/** A hand-made crate on the ground (900) with a lid; `lift` raises the whole drawing. */
const CRATE = ({
  category = 'objects',
  rootHint = 'translateY -10..0 (settle)',
  lidHint = 'rotate 0..-30',
  lift = 0,
} = {}) =>
  asset({
    id: `${category}-test-crate-flat-cut`,
    category,
    rig: 'parts',
    ground: 900,
    bones: {
      body: { parent: null, pivot: [500, 900], hint: rootHint },
      lid: { parent: 'body', pivot: [100, 300], hint: lidHint },
    },
    body:
      `<g data-gladoffice-bone="body"><rect x="100" y="${300 - lift}" width="800" height="600" fill="#2F6B57" data-gladoffice-swatch="primary"/>` +
      `<rect x="200" y="${600 - lift}" width="600" height="60" fill="#E47869" data-gladoffice-swatch="accent"/></g>` +
      `<g data-gladoffice-bone="lid"><rect x="90" y="${240 - lift}" width="820" height="60" fill="#ADB7D6" data-gladoffice-swatch="secondary"/>` +
      `<rect x="450" y="${200 - lift}" width="100" height="40" fill="#183E37" data-gladoffice-swatch="outline"/></g>`,
  })

test('a grounded root may leave or rock on the ground only in a part position that moves it by its own translateY or rotate hint', () => {
  const errs = (text, options) => rules(checkAsset(text, CRATE_FILE, options))
  // At rest the crate stands on the ground line.
  assert.deepEqual(errs(CRATE()), [])
  // Lifted by its root's own translateY or rotate hint: exempt from ground contact.
  const root = { partPosition: true, moved: ['body'] }
  assert.deepEqual(errs(CRATE({ lift: 10 }), root), [])
  assert.deepEqual(errs(CRATE({ rootHint: 'rotate -4..4 (shake)', lift: 10 }), root), [])
  assert.deepEqual(errs(CRATE({ lift: 10 }), { partPosition: true, moved: ['lid', 'body'] }), [])
  // Strict everywhere else: the setup, no moved bone, a child, a root without such a hint, a vehicle.
  assert.ok(errs(CRATE({ lift: 10 })).includes('ground'))
  assert.ok(errs(CRATE({ lift: 10 }), { partPosition: true }).includes('ground'))
  assert.ok(errs(CRATE({ lift: 10 }), { partPosition: true, moved: ['lid'] }).includes('ground'))
  assert.ok(
    errs(CRATE({ lift: 10, lidHint: 'translateY -10..0' }), {
      partPosition: true,
      moved: ['lid'],
    }).includes('ground'),
  )
  for (const rootHint of ['translateX 0..10', 'scale 0.9..1', 'rest', 'bob up and down'])
    assert.ok(errs(CRATE({ rootHint, lift: 10 }), root).includes('ground'), rootHint)
  const van = CRATE({ category: 'vehicles', lift: 10 })
  assert.ok(rules(checkAsset(van, 'vehicles-test-crate-flat-cut.svg', root)).includes('ground'))
  // Every other rule still applies in the exempt position.
  assert.ok(errs(CRATE({ lift: 400 }), root).includes('bounds'))
})

/** A hand-made lamp: a base, an arm hinged on it and a shade hinged at the arm's top end. */
const LAMP = ({ shadePivot = [500, 450] } = {}) =>
  asset({
    id: 'objects-test-lamp-flat-cut',
    rig: 'parts',
    bones: {
      base: { parent: null, pivot: [500, 900], hint: 'rest' },
      arm: { parent: 'base', pivot: [500, 700], hint: 'rotate -126..0 (fold)' },
      shade: { parent: 'arm', pivot: shadePivot, hint: 'rotate 0..30 (tilt)' },
    },
    body:
      '<g data-gladoffice-bone="base"><rect x="100" y="700" width="800" height="200" fill="#2F6B57" data-gladoffice-swatch="primary"/></g>' +
      '<g data-gladoffice-bone="arm"><rect x="480" y="450" width="40" height="260" fill="#ADB7D6" data-gladoffice-swatch="secondary"/></g>' +
      '<g data-gladoffice-bone="shade"><rect x="440" y="390" width="120" height="70" fill="#E47869" data-gladoffice-swatch="accent"/></g>',
  })

test('in a part position a pivot moves with its bone, so a child of a part at the end of its hint passes (pivot)', () => {
  const file = 'objects-test-lamp-flat-cut.svg'
  const errs = (text, options) => rules(checkAsset(text, file, options))
  const lamp = LAMP()
  assert.deepEqual(errs(lamp), [])
  // The arm folds to the end of its hint: the shade's hinge travels with the arm's top end.
  const folded = partSvg(lamp, metaOf(lamp), { arm: ['rotate', -126] })
  assert.deepEqual(errs(folded, { partPosition: true, moved: ['arm'] }), [])
  // A pivot that is not on its parts still fails, in the setup and in the part position.
  const off = LAMP({ shadePivot: [500, 150] })
  assert.ok(errs(off).includes('pivot'))
  const offFolded = partSvg(off, metaOf(off), { arm: ['rotate', -126] })
  assert.ok(errs(offFolded, { partPosition: true, moved: ['arm'] }).includes('pivot'))
})

test('a file written by --part passes --part-position; the transform is read, not waved through', () => {
  // The crate's body lifts by its own hint (-10) and its lid opens a little: the copy --part writes.
  const crate = CRATE()
  const meta = metaOf(crate)
  const errs = (text, options) => rules(checkAsset(text, CRATE_FILE, options))
  const posed = partSvg(crate, meta, { body: ['translateY', -10], lid: ['rotate', -5] })
  assert.match(posed, /data-gladoffice-bone="body" transform="matrix\(/)
  assert.deepEqual(errs(posed, { partPosition: true, moved: ['body', 'lid'] }), [])
  // Only as a part position: the setup never carries a transform.
  assert.ok(errs(posed).includes('transform'))
  // The shapes are measured where the transform puts them: 400 up leaves the viewBox.
  const high = partSvg(crate, meta, { body: ['translateY', -400] })
  assert.ok(errs(high, { partPosition: true, moved: ['body'] }).includes('bounds'))
  // ...and a body that is not lifted by its hint stays on the ground rule (a child's move,
  // here the lid's, never exempts it).
  const lifted = partSvg(CRATE({ lift: 0 }), meta, { body: ['translateY', -10] })
  assert.ok(errs(lifted, { partPosition: true, moved: ['lid'] }).includes('ground'))
  // Any other transform is still refused: on a shape, or not a matrix on a bone group.
  const onShape = crate.replace('<rect x="100"', '<rect transform="matrix(1 0 0 1 0 -10)" x="100"')
  assert.ok(errs(onShape, { partPosition: true }).includes('transform'))
  const rotate = crate.replace(
    '<g data-gladoffice-bone="lid">',
    '<g data-gladoffice-bone="lid" transform="rotate(-30)">',
  )
  assert.ok(errs(rotate, { partPosition: true }).includes('transform'))
})
