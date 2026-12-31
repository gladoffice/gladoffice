// SPDX-License-Identifier: Apache-2.0
// The Flatpak and its repository (docs/spec/desktop.md, Flatpak). Only desktop-flatpak.yml
// builds one: here are the files that go into it, the site, and the workflow.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  BUNDLE,
  PERMISSIONS,
  flatpakDesktopFile,
  metainfo,
  stageFiles,
  writeSite,
} from './flatpak.mjs'

const ID = 'com.gladoffice.GladOffice'
const ENTRY = [
  '[Desktop Entry]',
  'Name=GladOffice',
  'Exec=/opt/GladOffice/gladoffice %F',
  'Icon=gladoffice',
  'Actions=quickbar;',
  '',
  '[Desktop Action quickbar]',
  'Exec=gladoffice --quickbar',
  '',
].join('\n')

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-flatpak-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const put = (path, content) => {
    mkdirSync(join(dir, path, '..'), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  return { dir, put }
}

test("the Flatpak holds the .deb's app under names Flatpak exports, and says what it is", (t) => {
  const { dir, put } = scratch(t)
  put('root/opt/GladOffice/gladoffice', 'app')
  put('root/opt/GladOffice/resources/package-type', 'deb')
  put('root/usr/share/doc/gladoffice/licenses/index.html', 'notices')
  put(`root/usr/share/mime/packages/${ID}.xml`, '<mime-info/>')
  put('root/usr/share/icons/hicolor/512x512/apps/gladoffice.png', 'icon')
  put(`root/usr/share/applications/${ID}.desktop`, ENTRY)
  const files = join(dir, 'files')
  stageFiles(join(dir, 'root'), files, '1.0.0~alpha.1', new Date('2026-12-31T00:00:00Z'))
  const read = (path) => readFileSync(join(files, path), 'utf8')
  assert.equal(read('gladoffice/gladoffice'), 'app')
  assert.equal(read('gladoffice/resources/package-type'), 'flatpak')
  assert.equal(read('share/doc/gladoffice/licenses/index.html'), 'notices')
  assert.equal(read(`share/mime/packages/${ID}.xml`), '<mime-info/>')
  assert.equal(read(`share/icons/hicolor/512x512/apps/${ID}.png`), 'icon')
  assert.match(read(`share/applications/${ID}.desktop`), /^Exec=gladoffice %F$/m)
  assert.match(read(`share/metainfo/${ID}.metainfo.xml`), /version="1\.0\.0~alpha\.1"/)
  assert.match(read('bin/gladoffice'), /^exec zypak-wrapper \/app\/gladoffice\/gladoffice "\$@"$/m)
  if (process.platform !== 'win32')
    assert.ok(statSync(join(files, 'bin/gladoffice')).mode & 0o100, 'the command can be run')
})

test("the desktop file's command is the Flatpak's and its icon the app id", () => {
  const entry = flatpakDesktopFile(ENTRY)
  assert.match(entry, /^Exec=gladoffice %F$/m)
  assert.match(entry, /^Exec=gladoffice --quickbar$/m)
  assert.match(entry, new RegExp(`^Icon=${ID}$`, 'm'))
  assert.throws(() => flatpakDesktopFile('[Desktop Entry]\nExec=other %F\n'), /no Exec or Icon/)
  assert.throws(
    () => flatpakDesktopFile(`${ENTRY}TryExec=/opt/GladOffice/x\n`),
    /path of the \.deb/,
  )
})

test('the metainfo file is valid AppStream and calls a pre-release a development one', (t) => {
  const date = new Date('2026-12-31T00:00:00Z')
  assert.match(metainfo('1.0.0~beta.2', date), /date="2026-12-31" type="development"/)
  const text = metainfo('1.0.0', date)
  assert.match(text, /version="1\.0\.0" date="2026-12-31" type="stable"/)
  if (spawnSync('appstreamcli', ['--version']).status !== 0) return
  const { dir, put } = scratch(t)
  put(`${ID}.metainfo.xml`, text)
  const checked = spawnSync(
    'appstreamcli',
    ['validate', '--no-net', join(dir, `${ID}.metainfo.xml`)],
    { encoding: 'utf8' },
  )
  assert.equal(checked.status, 0, checked.stdout + checked.stderr)
})

test('the sandbox lets no program of the system be started, and lets the app print', () => {
  assert.ok(PERMISSIONS.includes('--socket=cups'))
  assert.ok(
    !PERMISSIONS.some((arg) => /org\.freedesktop\.Flatpak|session-bus|system-bus/.test(arg)),
  )
})

test('a file too large for the site is a release asset, and the site leads to it', (t) => {
  const { dir, put } = scratch(t)
  put('repo/config', '[core]')
  put('repo/summary', 'summary')
  put('repo/summary.sig', 'signature')
  put('repo/.lock', '')
  put('repo/tmp/cache/x', 'unfinished')
  put('repo/refs/heads/app/x', 'commit')
  put('repo/objects/ab/cdef.filez', 'x'.repeat(11))
  put('repo/objects/12/34.commit', 'small')
  const [site, assets] = [join(dir, 'site'), join(dir, 'assets')]
  assert.equal(writeSite(join(dir, 'repo'), 'v1.0.0', site, assets, 10), 1)
  assert.deepEqual(readdirSync(assets), ['flatpak-abcdef.filez'])
  assert.equal(
    readFileSync(join(site, '_redirects'), 'utf8'),
    '/repo/objects/ab/cdef.filez https://github.com/gladoffice/gladoffice/releases/download/v1.0.0/flatpak-abcdef.filez 302\n',
  )
  assert.ok(existsSync(join(site, 'repo/objects/12/34.commit')))
  assert.ok(existsSync(join(site, 'repo/refs/heads/app/x')))
  assert.deepEqual(readdirSync(join(site, 'repo')).sort(), [
    ...['config', 'objects', 'refs', 'summary', 'summary.sig'],
  ])
  const key = readFileSync(new URL('../apt/gladoffice.gpg', import.meta.url)).toString('base64')
  for (const file of ['gladoffice.flatpakrepo', 'gladoffice.flatpakref']) {
    const text = readFileSync(join(site, file), 'utf8')
    assert.match(text, /^Url=https:\/\/flatpak\.gladoffice\.com\/repo\/$/m)
    assert.ok(text.includes(`GPGKey=${key}\n`), `${file} carries the key`)
  }
  assert.match(readFileSync(join(site, '_headers'), 'utf8'), /! NEL/)
})

test("the Flatpak workflow takes the tag's checked .deb, starts by hand and publishes nothing", () => {
  const workflow = readFileSync(
    new URL('../../../.github/workflows/desktop-flatpak.yml', import.meta.url),
    'utf8',
  )
  assert.match(workflow, /^on:\n {2}workflow_dispatch:\n/m)
  assert.doesNotMatch(workflow, /^ {2}(push|pull_request|schedule|workflow_run|release):/m)
  assert.doesNotMatch(workflow, /contents: write|gh release (upload|create|edit)|wrangler/)
  const [make, sign] = workflow.split(/^ {2}repository:$/m)
  const order = (text, ...parts) =>
    parts.reduce((from, part) => {
      const at = text.indexOf(part, from)
      assert.notEqual(at, -1, part)
      return at + part.length
    }, 0)
  order(make, 'minisign -V', 'sha256sum -c', 'flatpak.mjs build', 'flatpak-smoke.sh')
  assert.doesNotMatch(make, /secrets\./)
  // the key is used only after the approval, on a repository that passed the smoke test
  order(sign, 'needs: build', 'environment: desktop-release', 'flatpak.mjs site', '--appstream')
  // desktop-release.yml would refuse a release that holds an unknown GladOffice-… asset
  assert.doesNotMatch(BUNDLE, /^GladOffice-/)
})
