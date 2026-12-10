// SPDX-License-Identifier: Apache-2.0
// The .deb's apt repository question, the repository the release builds and the
// updater's latest.json (docs/spec/desktop.md, Apt repository and Updates).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { APT_FOLDER, addAptSource, mergeScripts } from './deb-apt-source.mjs'
import { buildRepository } from './apt-repo.mjs'
import { latestJson } from './latest-json.mjs'

const has = (command) => spawnSync(command, ['--version'], { stdio: 'ignore' }).status === 0
const hasDpkg = has('dpkg-deb')
const hasBwrap =
  process.platform === 'linux' &&
  spawnSync('bwrap', ['--ro-bind', '/', '/', 'true'], { stdio: 'ignore' }).status === 0
const hasGpg = has('gpg')
const apt = (name) => readFileSync(join(APT_FOLDER, name), 'utf8')
const SOURCE_LINE =
  'deb [arch=amd64 signed-by=/usr/share/keyrings/gladoffice.gpg] https://apt.gladoffice.com stable main'

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-apt-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

/** A small package like the app's: control file and one payload file. */
function tinyDeb(dir, version = '0.2.0') {
  const root = join(dir, 'pkg')
  mkdirSync(join(root, 'DEBIAN'), { recursive: true })
  mkdirSync(join(root, 'usr/bin'), { recursive: true })
  writeFileSync(
    join(root, 'DEBIAN/control'),
    `Package: gladoffice\nVersion: ${version}\nArchitecture: amd64\nMaintainer: Tom Chen & GladOffice contributors\nDescription: test\n`,
  )
  writeFileSync(join(root, 'usr/bin/gladoffice'), '#!/bin/sh\n')
  chmodSync(join(root, 'usr/bin/gladoffice'), 0o755)
  const deb = join(dir, `gladoffice_${version}_amd64.deb`)
  const built = spawnSync('dpkg-deb', ['--root-owner-group', '-b', root, deb], { encoding: 'utf8' })
  assert.equal(built.status, 0, built.stderr)
  return deb
}

test('the .deb asks once through debconf whether to add the signed apt repository, yes by default', () => {
  const template = apt('templates')
  assert.match(template, /^Template: gladoffice\/add-repository$/m)
  assert.match(template, /^Type: boolean$/m)
  assert.match(template, /^Default: true$/m)
  assert.match(template, /^Description: Add the GladOffice repository for automatic updates\?$/m)
  assert.match(apt('config'), /db_input high gladoffice\/add-repository/)
  assert.ok(
    apt('postinst').includes(SOURCE_LINE.replace('/usr/share/keyrings/gladoffice.gpg', '$KEYRING')),
  )
  assert.match(apt('postinst'), /^KEYRING=\/usr\/share\/keyrings\/gladoffice\.gpg$/m)
  assert.match(apt('postrm'), /if \[ "\$1" = purge \]/)
  const config = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url)))
  const deb = config.bundle.linux.deb
  assert.equal(deb.files['/usr/share/gladoffice/gladoffice.gpg'], '../apt/gladoffice.gpg')
  assert.ok(deb.depends.some((dependency) => dependency.startsWith('debconf')))
  // the key the package installs is the one the repository is signed with (an OpenPGP key)
  const key = readFileSync(join(APT_FOLDER, 'gladoffice.gpg'))
  assert.equal(key[0] & 0x80, 0x80, 'a binary OpenPGP packet')
})

/** Runs a maintainer script under a fake debconf that answers `answer`. */
function maintainerScript(dir, name, args, answer) {
  const debconf = join(dir, 'debconf')
  mkdirSync(debconf, { recursive: true })
  writeFileSync(
    join(debconf, 'confmodule'),
    `db_get() { RET=${answer}; }\ndb_stop() { :; }\ndb_purge() { echo purged >"$DPKG_ROOT/purged"; }\n`,
  )
  return spawnSync(
    'bwrap',
    [
      '--ro-bind',
      '/',
      '/',
      '--dev',
      '/dev',
      '--bind',
      dir,
      dir,
      '--ro-bind',
      debconf,
      '/usr/share/debconf',
      'sh',
      join(APT_FOLDER, name),
      ...args,
    ],
    { encoding: 'utf8', env: { ...process.env, DPKG_ROOT: join(dir, 'root') } },
  )
}

test(
  'the postinst adds the source and key only with a yes, keeps a source file the user changed, and purge removes them',
  { skip: !hasBwrap },
  (t) => {
    const dir = scratch(t)
    const root = join(dir, 'root')
    mkdirSync(join(root, 'usr/share/gladoffice'), { recursive: true })
    writeFileSync(
      join(root, 'usr/share/gladoffice/gladoffice.gpg'),
      readFileSync(join(APT_FOLDER, 'gladoffice.gpg')),
    )
    const source = join(root, 'etc/apt/sources.list.d/gladoffice.list')
    const keyring = join(root, 'usr/share/keyrings/gladoffice.gpg')

    let run = maintainerScript(dir, 'postinst', ['configure'], 'false')
    assert.equal(run.status, 0, run.stderr)
    assert.equal(existsSync(source) || existsSync(keyring), false, 'no means nothing added')

    run = maintainerScript(dir, 'postinst', ['configure'], 'true')
    assert.equal(run.status, 0, run.stderr)
    assert.ok(readFileSync(source, 'utf8').split('\n').includes(SOURCE_LINE))
    assert.deepEqual(readFileSync(keyring), readFileSync(join(APT_FOLDER, 'gladoffice.gpg')))

    writeFileSync(source, `# ${SOURCE_LINE}\n`)
    run = maintainerScript(dir, 'postinst', ['configure', '0.1.0'], 'true')
    assert.equal(run.status, 0, run.stderr)
    assert.equal(
      readFileSync(source, 'utf8'),
      `# ${SOURCE_LINE}\n`,
      "an upgrade keeps the user's file",
    )

    run = maintainerScript(dir, 'postrm', ['remove'], 'true')
    assert.equal(run.status, 0, run.stderr)
    assert.ok(existsSync(source), 'a plain remove keeps the source')
    run = maintainerScript(dir, 'postrm', ['purge'], 'true')
    assert.equal(run.status, 0, run.stderr)
    assert.equal(existsSync(source) || existsSync(keyring), false)
    assert.ok(existsSync(join(root, 'purged')), 'the debconf answer is forgotten')
  },
)

test('a release .deb gets the debconf question and maintainer scripts', { skip: !hasDpkg }, (t) => {
  const deb = tinyDeb(scratch(t))
  addAptSource(deb)
  const info = spawnSync('dpkg-deb', ['-I', deb], { encoding: 'utf8' }).stdout
  for (const name of ['templates', 'config', 'postinst', 'postrm'])
    assert.match(info, new RegExp(`\\b${name}\\b`), name)
  const files = spawnSync('dpkg-deb', ['-c', deb], { encoding: 'utf8' }).stdout
  assert.match(files, /root\/root .*\.\/usr\/bin\/gladoffice$/m)
})

test('an Electron .deb keeps its own maintainer steps after the debconf part', () => {
  // electron-builder's after-install: bash, no `set -e`
  const theirs = "#!/bin/bash\n\nln -sf '/opt/GladOffice/gladoffice' '/usr/bin/gladoffice'\n"
  const merged = mergeScripts(apt('postinst'), theirs)
  assert.ok(merged.startsWith('#!/bin/bash\n'))
  assert.equal(merged.match(/^#!/gm).length, 1)
  const ours = merged.indexOf('. /usr/share/debconf/confmodule')
  const stop = merged.indexOf('db_stop')
  const link = merged.indexOf("ln -sf '/opt/GladOffice/gladoffice'")
  assert.ok(ours > 0 && ours < stop && stop < link)
  assert.ok(!/^exit 0$/m.test(merged.slice(0, link)), 'our script no longer ends the merged one')
  assert.match(merged.slice(0, link), /^set \+e$/m)
})

test(
  'the apt repository lists the newest package with its hashes and redirects the pool to the release asset',
  { skip: !hasDpkg || !hasGpg },
  (t) => {
    const dir = scratch(t)
    const deb = tinyDeb(dir)
    const gnupg = join(dir, 'gnupg')
    mkdirSync(gnupg, { mode: 0o700 })
    const env = { ...process.env, GNUPGHOME: gnupg }
    const made = spawnSync(
      'gpg',
      [
        '--batch',
        '--pinentry-mode',
        'loopback',
        '--passphrase',
        '',
        '--quick-gen-key',
        'Test <test@example.com>',
        'ed25519',
        'sign',
        '0',
      ],
      { env, encoding: 'utf8' },
    )
    assert.equal(made.status, 0, made.stderr)
    const previous = process.env.GNUPGHOME
    process.env.GNUPGHOME = gnupg
    t.after(() =>
      previous === undefined ? delete process.env.GNUPGHOME : (process.env.GNUPGHOME = previous),
    )

    const out = join(dir, 'repo')
    const built = buildRepository(deb, 'v0.2.0', out, { key: 'test@example.com' })
    assert.equal(built.filename, 'pool/main/g/gladoffice/gladoffice_0.2.0_amd64.deb')
    const packages = readFileSync(join(out, 'dists/stable/main/binary-amd64/Packages'), 'utf8')
    const bytes = readFileSync(deb)
    assert.match(packages, /^Package: gladoffice$/m)
    assert.match(packages, /^Version: 0\.2\.0$/m)
    assert.match(packages, new RegExp(`^Filename: ${built.filename}$`, 'm'))
    assert.match(
      packages,
      new RegExp(`^SHA256: ${createHash('sha256').update(bytes).digest('hex')}$`, 'm'),
    )
    const release = readFileSync(join(out, 'dists/stable/Release'), 'utf8')
    const packagesHash = createHash('sha256').update(packages).digest('hex')
    assert.match(
      release,
      new RegExp(` ${packagesHash} +${packages.length} main/binary-amd64/Packages$`, 'm'),
    )
    assert.match(release, /^Suite: stable$/m)
    assert.equal(
      readFileSync(join(out, '_redirects'), 'utf8'),
      `/${built.filename} https://github.com/gladoffice/gladoffice/releases/download/v0.2.0/GladOffice-linux-amd64.deb 302\n`,
    )
    assert.ok(existsSync(join(out, 'gladoffice.gpg')))
    for (const signed of ['InRelease', 'Release.gpg']) {
      const args =
        signed === 'InRelease'
          ? [join(out, 'dists/stable/InRelease')]
          : [join(out, 'dists/stable/Release.gpg'), join(out, 'dists/stable/Release')]
      const verify = spawnSync('gpg', ['--verify', ...args], { env, encoding: 'utf8' })
      assert.equal(verify.status, 0, `${signed}: ${verify.stderr}`)
    }
  },
)

test(
  "a pre-release .deb is packaged with Debian's ~ and the apt repository takes the tag in that form",
  { skip: !hasDpkg },
  (t) => {
    const dir = scratch(t)
    // as Tauri builds it: the app's semantic version
    const deb = tinyDeb(dir, '1.0.0-alpha.1')
    addAptSource(deb)
    const field = (name) =>
      spawnSync('dpkg-deb', ['--field', deb, name], { encoding: 'utf8' }).stdout.trim()
    assert.equal(field('Version'), '1.0.0~alpha.1')
    const built = buildRepository(deb, 'v1.0.0-alpha.1', join(dir, 'repo'))
    assert.equal(built.version, '1.0.0~alpha.1')
    assert.equal(built.filename, 'pool/main/g/gladoffice/gladoffice_1.0.0~alpha.1_amd64.deb')
    // as electron-builder builds it: already in Debian's form
    const electron = tinyDeb(join(dir, 'electron'), '1.0.0~alpha.1')
    addAptSource(electron)
    assert.equal(
      spawnSync('dpkg-deb', ['--field', electron, 'Version'], { encoding: 'utf8' }).stdout.trim(),
      '1.0.0~alpha.1',
    )
    // a package left in the semantic form, which apt would rank above 1.0.0, is refused
    const raw = tinyDeb(join(dir, 'raw'), '1.0.0-alpha.1')
    assert.throws(
      () => buildRepository(raw, 'v1.0.0-alpha.1', join(dir, 'repo2')),
      /packages as 1\.0\.0~alpha\.1/,
    )
  },
)

test('latest.json lists the AppImage and the Windows installer with their signatures at the tag', () => {
  const files = {
    'GladOffice-linux-x86_64.AppImage.sig': 'linux-signature\n',
    'GladOffice-windows-x64-setup.exe.sig': 'windows-signature\n',
  }
  const read = (path) => {
    const name = path.split(/[\\/]/).at(-1)
    if (!(name in files)) throw new Error('missing')
    return files[name]
  }
  const date = new Date('2026-11-10T12:00:00Z')
  const latest = latestJson('assets', 'v0.2.0', { date, read })
  assert.equal(latest.version, '0.2.0')
  assert.equal(latest.pub_date, '2026-11-10T12:00:00.000Z')
  const base = 'https://github.com/gladoffice/gladoffice/releases/download/v0.2.0/'
  assert.deepEqual(latest.platforms['linux-x86_64'], {
    signature: 'linux-signature',
    url: `${base}GladOffice-linux-x86_64.AppImage`,
  })
  assert.deepEqual(latest.platforms['windows-x86_64-nsis'], {
    signature: 'windows-signature',
    url: `${base}GladOffice-windows-x64-setup.exe`,
  })
  assert.equal(
    Object.keys(latest.platforms).some((target) => target.endsWith('-deb')),
    false,
  )
  const local = latestJson('assets', 'v0.2.0', { base: 'http://127.0.0.1:4480/', read })
  assert.equal(
    local.platforms['linux-x86_64'].url,
    'http://127.0.0.1:4480/GladOffice-linux-x86_64.AppImage',
  )
})
