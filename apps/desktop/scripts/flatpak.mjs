// SPDX-License-Identifier: Apache-2.0
// The Flatpak of a released .deb, and its repository (docs/spec/desktop.md, Flatpak): the app is
// the published one, so nothing is compiled here.
//
//   node scripts/flatpak.mjs build <GladOffice-linux-amd64.deb> <out dir>
//     writes <out dir>/repo, an unsigned OSTree repository with the app; needs flatpak, dpkg-deb
//     and appstreamcli with its compose part, and the runtime and the base installed
//   node scripts/flatpak.mjs site <repo> <tag> <site dir> <assets dir> --key <gpg key id>
//     signs the repository and writes the site of flatpak.gladoffice.com and what goes to the
//     tag's GitHub release: the bundle and the files too large for the site
//   node scripts/flatpak.mjs refs        the runtime and the base to install, one a line
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { LINUX_APP_ID } from './package.mjs'

const desktop = fileURLToPath(new URL('..', import.meta.url))
export const RUNTIME_VERSION = '26.08'
const RUNTIME = 'org.freedesktop.Platform'
const BASE = 'org.electronjs.Electron2.BaseApp'
const BRANCH = 'stable'
export const SITE = 'https://flatpak.gladoffice.com'
const FLATHUB = 'https://dl.flathub.org/repo/flathub.flatpakrepo'
/**
 * Not `GladOffice-…`: desktop-release.yml takes every such asset for a package of an earlier run,
 * which must be in the signed SHA256SUMS.
 */
export const BUNDLE = 'gladoffice-linux-x86_64.flatpak'
/** a Cloudflare Pages file may not exceed 25 MiB */
const SITE_FILE_LIMIT = 25 * 1024 * 1024

/** What the app may reach outside its sandbox, each with its reason in desktop.md. */
export const PERMISSIONS = [
  '--share=network',
  '--share=ipc',
  '--socket=wayland',
  '--socket=fallback-x11',
  '--socket=pulseaudio',
  '--device=all',
  '--filesystem=host',
  '--talk-name=org.freedesktop.secrets',
  '--talk-name=org.freedesktop.FileManager1',
]

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (result.error || result.status !== 0)
    throw new Error(`${command} ${args[0]}: ${result.error?.message || result.stderr.trim()}`)
  return result.stdout
}

/** The .deb's desktop file for the Flatpak: its command, and the icon Flatpak exports. */
export function flatpakDesktopFile(text) {
  const changed = text
    .replaceAll(/^Exec="?\/opt\/GladOffice\/gladoffice"?(?= |$)/gm, 'Exec=gladoffice')
    .replaceAll(/^Icon=gladoffice$/gm, `Icon=${LINUX_APP_ID}`)
  if (!/^Exec=gladoffice /m.test(changed) || !changed.includes(`Icon=${LINUX_APP_ID}`))
    throw new Error("The .deb's desktop file has no Exec or Icon line of ours")
  if (changed.includes('/opt/')) throw new Error('The desktop file names a path of the .deb')
  return changed
}

/** The software centre's description, for the .deb's version (1.0.0~alpha.1) and a date. */
export function metainfo(version, date) {
  return readFileSync(join(desktop, 'flatpak', `${LINUX_APP_ID}.metainfo.xml`), 'utf8')
    .replace('@VERSION@', version)
    .replace('@DATE@', date.toISOString().slice(0, 10))
    .replace('@TYPE@', version.includes('~') ? 'development' : 'stable')
}

/** The app's files under /app, from the unpacked .deb. */
export function stageFiles(root, files, version, date = new Date()) {
  const share = join(files, 'share')
  const put = (from, to) => {
    mkdirSync(join(to, '..'), { recursive: true })
    cpSync(from, to, { recursive: true, verbatimSymlinks: true })
  }
  const app = join(files, 'gladoffice')
  put(join(root, 'opt/GladOffice'), app)
  // how the app knows that Flatpak updates it (electron/updates.ts, packageKind)
  writeFileSync(join(app, 'resources/package-type'), 'flatpak')
  put(join(root, 'usr/share/doc/gladoffice'), join(share, 'doc/gladoffice'))
  const mime = `mime/packages/${LINUX_APP_ID}.xml`
  put(join(root, 'usr/share', mime), join(share, mime))
  const icons = join(root, 'usr/share/icons/hicolor')
  for (const size of readdirSync(icons))
    put(
      join(icons, size, 'apps/gladoffice.png'),
      join(share, 'icons/hicolor', size, `apps/${LINUX_APP_ID}.png`),
    )
  const entry = `applications/${LINUX_APP_ID}.desktop`
  mkdirSync(join(share, 'applications'), { recursive: true })
  writeFileSync(
    join(share, entry),
    flatpakDesktopFile(readFileSync(join(root, 'usr/share', entry), 'utf8')),
  )
  mkdirSync(join(share, 'metainfo'), { recursive: true })
  writeFileSync(join(share, 'metainfo', `${LINUX_APP_ID}.metainfo.xml`), metainfo(version, date))
  mkdirSync(join(files, 'bin'), { recursive: true })
  copyFileSync(join(desktop, 'flatpak/gladoffice.sh'), join(files, 'bin/gladoffice'))
  chmodSync(join(files, 'bin/gladoffice'), 0o755)
}

export function build(deb, out) {
  const work = mkdtempSync(join(tmpdir(), 'gladoffice-flatpak-'))
  try {
    const root = join(work, 'root')
    const app = join(work, 'app')
    const files = join(app, 'files')
    run('dpkg-deb', ['--extract', deb, root])
    // nothing is compiled, so the runtime stands in for its much larger SDK
    run('flatpak', [
      ...['build-init', '--arch=x86_64', `--base=${BASE}`, `--base-version=${RUNTIME_VERSION}`],
      ...[app, LINUX_APP_ID, RUNTIME, RUNTIME, RUNTIME_VERSION],
    ])
    stageFiles(root, files, run('dpkg-deb', ['--field', deb, 'Version']).trim())
    // the list software centres read; without it they do not show the app
    run('appstreamcli', [
      ...['compose', '--prefix=/', `--origin=${LINUX_APP_ID}`, `--result-root=${files}`],
      `--data-dir=${join(files, 'share/app-info/xmls')}`,
      `--icons-dir=${join(files, 'share/app-info/icons/flatpak')}`,
      ...[`--components=${LINUX_APP_ID}`, files],
    ])
    run('flatpak', ['build-finish', '--command=gladoffice', ...PERMISSIONS, app])
    const repo = join(out, 'repo')
    rmSync(repo, { recursive: true, force: true })
    mkdirSync(out, { recursive: true })
    run('flatpak', ['build-export', '--arch=x86_64', repo, app, BRANCH])
    run('flatpak', ['build-update-repo', repo])
    return repo
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function* walk(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) yield* walk(path)
    else yield path
  }
}

const keyFile = (section, entries) =>
  [`[${section}]`, ...Object.entries(entries).map(([key, value]) => `${key}=${value}`), ''].join(
    '\n',
  )

/** The site's files from a signed repository; answers the assets the release needs for it. */
export function writeSite(repo, tag, site, assets, limit = SITE_FILE_LIMIT) {
  rmSync(site, { recursive: true, force: true })
  mkdirSync(assets, { recursive: true })
  const redirects = []
  // the rest of the folder is OSTree's own: locks, unfinished work
  for (const part of ['config', 'summary', 'summary.sig', 'summary.idx', 'summary.idx.sig'])
    if (existsSync(join(repo, part))) cpSync(join(repo, part), join(site, 'repo', part))
  for (const part of ['objects', 'refs', 'summaries']) {
    if (!existsSync(join(repo, part))) continue
    for (const path of walk(join(repo, part))) {
      const name = relative(repo, path).split(sep).join('/')
      if (statSync(path).size > limit) {
        const asset = `flatpak-${name.replace(/^objects\//, '').replace('/', '')}`
        copyFileSync(path, join(assets, asset))
        redirects.push(
          `/repo/${name} https://github.com/gladoffice/gladoffice/releases/download/${tag}/${asset} 302`,
        )
      } else {
        mkdirSync(join(site, 'repo', name, '..'), { recursive: true })
        copyFileSync(path, join(site, 'repo', name))
      }
    }
  }
  const GPGKey = readFileSync(join(desktop, 'apt/gladoffice.gpg')).toString('base64')
  const Url = `${SITE}/repo/`
  writeFileSync(
    join(site, 'gladoffice.flatpakrepo'),
    keyFile('Flatpak Repo', {
      Title: 'GladOffice',
      Url,
      Homepage: 'https://gladoffice.com',
      GPGKey,
    }),
  )
  writeFileSync(
    join(site, 'gladoffice.flatpakref'),
    keyFile('Flatpak Ref', {
      ...{ Name: LINUX_APP_ID, Branch: BRANCH, Title: 'GladOffice', Url },
      ...{ SuggestRemoteName: 'gladoffice', RuntimeRepo: FLATHUB, IsRuntime: false, GPGKey },
    }),
  )
  writeFileSync(join(site, '_redirects'), redirects.map((line) => `${line}\n`).join(''))
  // as on every Pages site (NO_ERROR_REPORTS in apps/web/config/static-headers.ts)
  writeFileSync(join(site, '_headers'), '/*\n  ! NEL\n  ! Report-To\n')
  return redirects.length
}

function signedSite(repo, tag, site, assets, key) {
  run('flatpak', ['build-sign', `--gpg-sign=${key}`, repo])
  run('flatpak', [
    ...['build-update-repo', '--title=GladOffice', `--default-branch=${BRANCH}`],
    ...[`--gpg-sign=${key}`, repo],
  ])
  writeSite(repo, tag, site, assets)
  // the bundle adds the repository, which later versions then come from
  const bundle = join(assets, BUNDLE)
  run('flatpak', [
    ...['build-bundle', '--arch=x86_64', `--repo-url=${SITE}/repo/`, `--runtime-repo=${FLATHUB}`],
    ...[`--gpg-keys=${join(desktop, 'apt/gladoffice.gpg')}`, repo, `${bundle}.part`],
    ...[LINUX_APP_ID, BRANCH],
  ])
  renameSync(`${bundle}.part`, bundle)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    options: { key: { type: 'string' } },
    allowPositionals: true,
  })
  const [command, ...args] = positionals
  if (command === 'refs')
    console.log(
      `runtime/${RUNTIME}/x86_64/${RUNTIME_VERSION}\napp/${BASE}/x86_64/${RUNTIME_VERSION}`,
    )
  else if (command === 'build' && args.length === 2) console.log(build(...args))
  else if (command === 'site' && args.length === 4 && values.key) signedSite(...args, values.key)
  else {
    console.error(
      'Usage: flatpak.mjs build <.deb> <out dir> | site <repo> <tag> <site dir> <assets dir> --key <id> | refs',
    )
    process.exit(2)
  }
}
