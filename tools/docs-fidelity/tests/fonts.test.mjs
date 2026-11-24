// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  checkFontconfig,
  EDITOR_FONTS,
  fontconfigXml,
  OFFICE_ALIASES,
  pdfFontNames,
  writeFontconfig,
} from '../fonts.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const hasFcMatch = spawnSync('fc-match', ['--version'], { stdio: 'ignore' }).status === 0

test('every metric-compatible pair of the editor has an alias, and Aptos and Calibri Light too', () => {
  const source = readFileSync(join(ROOT, 'packages/fonts/src/metric-compatible.ts'), 'utf8')
  const pairs = [...source.matchAll(/\['([^']+)',\s*\[([^\]]+)\]\]/g)].map(([, face, names]) => [
    face,
    [...names.matchAll(/'([^']+)'/g)].map((m) => m[1]),
  ])
  assert.ok(pairs.length >= 5, 'the editor lists its metric-compatible pairs')
  const aliased = new Map(
    OFFICE_ALIASES.flatMap(([face, names]) => names.map((name) => [name, face])),
  )
  for (const [face, names] of pairs)
    for (const name of names) {
      assert.ok(aliased.has(name), `${name} has no alias`)
      // the editor's face is "Carlito" in the list and "Carlito GO" in the file
      assert.ok(aliased.get(name).startsWith(face), `${name} goes to ${aliased.get(name)}`)
    }
  for (const name of ['Aptos', 'Aptos Display', 'Aptos Narrow', 'Calibri Light'])
    assert.equal(aliased.get(name), 'Carlito GO')
})

test('the aliased faces are the family names inside the editor font files', () => {
  assert.ok(existsSync(EDITOR_FONTS))
  const files = readdirSync(EDITOR_FONTS)
  for (const [face] of OFFICE_ALIASES) {
    const stem = face.replace(/ GO$/, '').replace(/ /g, '')
    assert.ok(
      files.some((name) => name.startsWith(`${stem}-`) && name.endsWith('.ttf')),
      `no TrueType file for ${face}`,
    )
  }
})

test('fontconfigXml includes the system configuration, one folder and an alias per name', () => {
  const xml = fontconfigXml({ fontsDir: '/x/fonts', cacheDir: '/x/cache' })
  assert.ok(xml.includes('<include ignore_missing="yes">/etc/fonts/fonts.conf</include>'))
  assert.ok(xml.includes('<dir>/x/fonts</dir>'))
  assert.ok(xml.includes('<cachedir>/x/cache</cachedir>'))
  const names = OFFICE_ALIASES.flatMap(([, n]) => n)
  assert.equal(xml.match(/<match target="pattern">/g).length, names.length)
  assert.ok(
    xml.includes(
      '<test qual="any" name="family"><string>Calibri</string></test>\n    <edit name="family" mode="prepend" binding="same"><string>Carlito GO</string></edit>',
    ),
  )
  assert.ok(!xml.includes('woff2'))
})

test('writeFontconfig links the TrueType files only, WOFF2 files stay out', () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-fidelity-fonts-'))
  try {
    const file = writeFontconfig(dir)
    assert.equal(file, join(dir, 'fonts.conf'))
    const linked = readdirSync(join(dir, 'fonts'))
    assert.ok(linked.includes('Carlito-Regular.ttf') && linked.includes('Caladea-Bold.ttf'))
    assert.ok(linked.every((name) => name.endsWith('.ttf')))
    assert.ok(lstatSync(join(dir, 'fonts', linked[0])).isSymbolicLink())
    writeFontconfig(dir) // again: nothing breaks, nothing doubles
    assert.equal(readdirSync(join(dir, 'fonts')).length, linked.length)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test(
  'fontconfig gives Calibri, Aptos and Cambria the editor’s faces',
  { skip: !hasFcMatch },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'docs-fidelity-fonts-'))
    try {
      assert.deepEqual(checkFontconfig(writeFontconfig(dir)), [])
      const match = (name) =>
        spawnSync('fc-match', ['-f', '%{family[0]}', name], {
          encoding: 'utf8',
          env: { ...process.env, FONTCONFIG_FILE: join(dir, 'fonts.conf') },
        }).stdout
      assert.equal(match('Calibri'), 'Carlito GO')
      assert.equal(match('Aptos'), 'Carlito GO')
      assert.equal(match('Cambria'), 'Caladea')
      assert.equal(match('Times New Roman'), 'Liberation Serif')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  },
)

test('checkFontconfig names what does not get its face', { skip: !hasFcMatch }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'docs-fidelity-fonts-'))
  try {
    // a configuration with no aliases and no editor fonts
    const bare = join(dir, 'bare.conf')
    writeFileSync(
      bare,
      '<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd"><fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include></fontconfig>',
    )
    const wrong = checkFontconfig(bare)
    assert.ok(wrong.some((w) => w.name === 'Aptos' && w.want === 'Carlito GO'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('pdfFontNames lists the fonts of pdffonts output once each, without the subset tag', () => {
  const output = `name                                 type              encoding         emb sub uni object ID
------------------------------------ ----------------- ---------------- --- --- --- ---------
BAAAAA+CarlitoGO                     TrueType          WinAnsi          yes yes yes     28  0
CAAAAA+CarlitoGO-Bold                TrueType          WinAnsi          yes yes yes     38  0
DAAAAA+CarlitoGO                     TrueType          Identity-H       yes yes yes     33  0
Helvetica                            Type 1            WinAnsi          no  no  no       9  0
`
  assert.deepEqual(pdfFontNames(output), ['CarlitoGO', 'CarlitoGO-Bold', 'Helvetica'])
  assert.deepEqual(pdfFontNames('name type\n----\n'), [])
})
