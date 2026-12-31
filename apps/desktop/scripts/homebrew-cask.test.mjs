// SPDX-License-Identifier: Apache-2.0
import test from 'node:test'
import assert from 'node:assert/strict'
import { homebrewCask } from './homebrew-cask.mjs'
import { RELEASE_ASSETS } from './release-assets.mjs'

const APPIMAGE = RELEASE_ASSETS['linux-appimage']
const hash = 'a1'.repeat(32)
const sums = [
  `${'0'.repeat(64)}  ${APPIMAGE}.minisig`,
  `${hash}  ${APPIMAGE}`,
  `${'1'.repeat(64)}  ${RELEASE_ASSETS['linux-deb']}`,
  '',
].join('\n')

test('the Homebrew cask names the version, the hash and the AppImage of the release', () => {
  const cask = homebrewCask('1.0.0-alpha.1', sums)
  assert.match(cask, /^ {2}version "1\.0\.0-alpha\.1"$/m)
  assert.ok(cask.includes(`\n  sha256 "${hash}"\n`))
  assert.doesNotMatch(cask, /\{\{/)
  assert.ok(cask.includes(`/releases/download/v#{version}/${APPIMAGE}"`))
  assert.ok(cask.includes(`app_image "${APPIMAGE}"`))
})

test('the Homebrew cask is for x86_64 Linux and leaves updates to the app', () => {
  const cask = homebrewCask('1.0.0', sums)
  for (const line of ['auto_updates true', 'depends_on arch: :x86_64', 'depends_on :linux'])
    assert.ok(cask.includes(`\n  ${line}\n`), line)
})

test("the Homebrew cask's stanzas are in the order brew style asks for", () => {
  const cask = homebrewCask('1.0.0', sums)
  const stanzas = [...cask.matchAll(/^ {2}([a-z]\w*)/gm)].map((match) => match[1])
  assert.equal(
    stanzas.filter((name) => name !== 'end').join(' '),
    'version sha256 url name desc homepage livecheck auto_updates depends_on depends_on app_image zap',
  )
  // brew audit: at most 80 characters, no article first, not the app's name
  const desc = /desc "(.*)"/.exec(cask)[1]
  assert.ok(desc.length <= 80 && !/^(?:an?|the) |gladoffice/i.test(desc), desc)
})

test('a release without the AppImage and a tag for a version are refused', () => {
  const mac = `${hash}  ${RELEASE_ASSETS['macos-dmg']}\n`
  assert.throws(() => homebrewCask('1.0.0', mac), /without Linux/)
  assert.throws(() => homebrewCask('v1.0.0', sums), /Not a version/)
})
