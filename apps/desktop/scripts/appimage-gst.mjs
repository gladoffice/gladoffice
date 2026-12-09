// SPDX-License-Identifier: Apache-2.0
// The AppImage's own GStreamer plugins, base and good only (docs/spec/desktop.md, Linux media).
//   node appimage-gst.mjs stage <system plugin folder> <folder>  copies the allowed plugins
//   node appimage-gst.mjs verify <AppDir>                         fails on any other plugin
//   node appimage-gst.mjs build [tauri build args]                the package's build script
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ALLOWED = new Set(['gstreamer', 'gst-plugins-base', 'gst-plugins-good'])
// what the webview's WebM export (VP9 + Opus) needs, so a runner without -good fails the build
const WEBM = [
  'libgstapp.so',
  'libgstcoreelements.so',
  'libgstmatroska.so',
  'libgstopus.so',
  'libgstvpx.so',
]

// A plugin names its source module in its GstPluginDesc as a NUL-terminated string; a
// broader `gst-…` pattern would also catch quark and marker names.
export function pluginSources(bytes) {
  const text = Buffer.from(bytes).toString('latin1')
  const found = new Set()
  // the closing NUL is a lookahead: it is also the opening NUL of a source right after
  for (const match of text.matchAll(
    /\0(gstreamer|gst-plugins-[a-z]+|gst-libav|gst-plugin-[a-z0-9]+)(?=\0)/g,
  ))
    found.add(match[1])
  return [...found].sort()
}

export function allowedPlugin(bytes) {
  const sources = pluginSources(bytes)
  return sources.length > 0 && sources.every((source) => ALLOWED.has(source))
}

const plugins = (folder) =>
  readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.so'))
    .map((entry) => entry.name)
    .sort()

// the Debian package that installed a file (the release builds on Ubuntu)
function dpkgOwner(path) {
  const result = spawnSync('dpkg', ['-S', realpathSync(path)], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`no Debian package owns ${path}: ${result.stderr}`)
  return result.stdout.split(':')[0].trim()
}

// Debian's copyright files point to licence texts in /usr/share/common-licenses instead of
// repeating them; a sentence's closing full stop is not part of the name
const licenseNames = (text) => [
  ...new Set(
    [...text.matchAll(/\/usr\/share\/common-licenses\/([A-Za-z0-9.+-]+)/g)].map((m) =>
      m[1].replace(/\.+$/, ''),
    ),
  ),
]

/**
 * The allowed plugins of `from` into `to`, and in `to/doc` each one's package copyright file,
 * the licence texts those name (`common-licenses/`) and `plugins.txt` (plugin, package):
 * linuxdeploy copies the copyright files of the libraries it deploys, not of these plugins.
 * `owner`, `docs` and `licenses` are the tests'.
 */
export function stage(
  from,
  to,
  { owner = dpkgOwner, docs = '/usr/share/doc', licenses = '/usr/share/common-licenses' } = {},
) {
  rmSync(to, { recursive: true, force: true })
  mkdirSync(join(to, 'doc', 'common-licenses'), { recursive: true })
  const kept = plugins(from).filter((name) => allowedPlugin(readFileSync(join(from, name))))
  const lines = []
  for (const name of kept) {
    const pkg = owner(join(from, name))
    const copyright = join(docs, pkg, 'copyright')
    if (!existsSync(copyright)) throw new Error(`${pkg} has no copyright file at ${copyright}`)
    for (const license of licenseNames(readFileSync(copyright, 'utf8'))) {
      const text = join(licenses, license)
      if (!existsSync(text)) throw new Error(`${pkg}'s copyright names ${text}, which is missing`)
      copyFileSync(text, join(to, 'doc', 'common-licenses', license))
    }
    mkdirSync(join(to, 'doc', pkg), { recursive: true })
    copyFileSync(copyright, join(to, 'doc', pkg, 'copyright'))
    copyFileSync(join(from, name), join(to, name))
    lines.push(`${name} ${pkg}`)
  }
  writeFileSync(join(to, 'doc', 'plugins.txt'), `${lines.join('\n')}\n`)
  writeFileSync(
    join(to, 'doc', 'README'),
    'The GStreamer plugins in usr/lib/gstreamer-1.0 and their Debian packages (plugins.txt),\n' +
      "each package's copyright file, and in common-licenses/ the licence texts those files\n" +
      'name under /usr/share/common-licenses.\n',
  )
  return kept
}

// where tauri.conf.json puts the staged doc folder in the AppImage
const DOC = join('usr', 'share', 'doc', 'gladoffice', 'gstreamer')

function unlicensed(appDir, names) {
  const doc = join(appDir, DOC)
  const listed = new Map()
  try {
    for (const line of readFileSync(join(doc, 'plugins.txt'), 'utf8').split('\n')) {
      const [name, pkg] = line.split(' ')
      if (name && pkg) listed.set(name, pkg)
    }
  } catch {}
  const unnamed = names.filter((name) => !listed.has(name))
  if (unnamed.length) throw new Error(`no package named for: ${unnamed.join(', ')} (${doc})`)
  const missing = names.filter((name) => !existsSync(join(doc, listed.get(name), 'copyright')))
  if (missing.length)
    throw new Error(
      `no copyright file: ${missing.map((name) => `${name} (${listed.get(name)})`).join('; ')}`,
    )
  const named = new Set()
  for (const pkg of new Set(listed.values()))
    for (const license of licenseNames(readFileSync(join(doc, pkg, 'copyright'), 'utf8')))
      named.add(license)
  const absent = [...named].filter((license) => !existsSync(join(doc, 'common-licenses', license)))
  if (absent.length) throw new Error(`licence texts missing: ${absent.sort().join(', ')}`)
}

export function verify(appDir) {
  const folder = join(appDir, 'usr', 'lib', 'gstreamer-1.0')
  const names = plugins(folder)
  const refused = names
    .map((name) => ({ name, sources: pluginSources(readFileSync(join(folder, name))) }))
    .filter(({ sources }) => !sources.length || sources.some((source) => !ALLOWED.has(source)))
  if (!names.length) throw new Error(`no GStreamer plugins in ${folder}`)
  const missing = WEBM.filter((name) => !names.includes(name))
  if (missing.length) throw new Error(`plugins missing for WebM: ${missing.join(', ')}`)
  if (refused.length)
    throw new Error(
      `plugins from outside GStreamer's core, base and good: ${refused
        .map(({ name, sources }) => `${name} (${sources.join(', ') || 'unknown source'})`)
        .join('; ')}`,
    )
  unlicensed(appDir, names)
  return names
}

// the folder the workflows stage into and tauri.conf.json maps the licences from
const STAGED = fileURLToPath(new URL('../../../.cache/gst-plugins', import.meta.url))

/** `tauri build` with `args`; on Linux the AppImage's plugins staged first, as in the workflows */
function build(args) {
  const env = { ...process.env }
  if (process.platform === 'linux') {
    stage('/usr/lib/x86_64-linux-gnu/gstreamer-1.0', STAGED)
    env.GSTREAMER_PLUGINS_DIR = STAGED
  }
  const run = spawnSync('tauri', ['build', ...args], {
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32',
  })
  return run.status ?? 1
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...args] = process.argv.slice(2)
  try {
    if (command === 'build') process.exitCode = build(args)
    else if (command === 'stage' && args.length === 2) {
      const kept = stage(args[0], args[1])
      console.log(`staged ${kept.length} GStreamer plugins in ${args[1]}`)
    } else if (command === 'verify' && args.length === 1) {
      const names = verify(args[0])
      console.log(`${names.length} GStreamer plugins, all core, base or good:\n${names.join('\n')}`)
    } else {
      console.error(
        'usage: appimage-gst.mjs stage <plugin folder> <folder> | verify <AppDir> | build [args]',
      )
      process.exitCode = 2
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
