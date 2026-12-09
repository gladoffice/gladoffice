// SPDX-License-Identifier: Apache-2.0
// The AppImage's own GStreamer plugins, base and good only (docs/spec/desktop.md, Linux media).
//   node appimage-gst.mjs stage <system plugin folder> <folder>  copies the allowed plugins
//   node appimage-gst.mjs verify <AppDir>                         fails on any other plugin
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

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

export function stage(from, to) {
  rmSync(to, { recursive: true, force: true })
  mkdirSync(to, { recursive: true })
  const kept = plugins(from).filter((name) => allowedPlugin(readFileSync(join(from, name))))
  for (const name of kept) copyFileSync(join(from, name), join(to, name))
  return kept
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
  return names
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, ...args] = process.argv.slice(2)
  try {
    if (command === 'stage' && args.length === 2) {
      const kept = stage(args[0], args[1])
      console.log(`staged ${kept.length} GStreamer plugins in ${args[1]}`)
    } else if (command === 'verify' && args.length === 1) {
      const names = verify(args[0])
      console.log(`${names.length} GStreamer plugins, all core, base or good:\n${names.join('\n')}`)
    } else {
      console.error('usage: appimage-gst.mjs stage <plugin folder> <folder> | verify <AppDir>')
      process.exitCode = 2
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
