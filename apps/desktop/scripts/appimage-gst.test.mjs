// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { allowedPlugin, pluginSources, stage, verify } from './appimage-gst.mjs'

// the strings a plugin's GstPluginDesc holds, between other bytes of the file
const plugin = (...strings) => Buffer.from(`\x7fELF\0${strings.join('\0')}\0tail`, 'latin1')

test("a plugin's source is read from its own file", () => {
  assert.deepEqual(pluginSources(plugin('vpx', 'gst-plugins-good', 'GStreamer Good Plug-ins')), [
    'gst-plugins-good',
  ])
  assert.deepEqual(pluginSources(plugin('coreelements', 'gstreamer')), ['gstreamer'])
  // quark and marker names are not sources
  assert.deepEqual(pluginSources(plugin('gst-sparse-file-io-error-quark', 'gstreamer')), [
    'gstreamer',
  ])
  // two sources side by side share one NUL
  assert.deepEqual(pluginSources(plugin('gstreamer', 'gst-plugins-bad')), [
    'gst-plugins-bad',
    'gstreamer',
  ])
  assert.equal(allowedPlugin(plugin('gstreamer', 'gst-plugins-bad')), false)
  // a source inside a longer string is not one
  assert.deepEqual(pluginSources(Buffer.from('xgst-plugins-bad\0', 'latin1')), [])
  assert.equal(allowedPlugin(plugin('opus', 'gst-plugins-base')), true)
  assert.equal(allowedPlugin(plugin('openh264', 'gst-plugins-bad')), false)
  assert.equal(allowedPlugin(plugin('x264', 'gst-plugins-ugly')), false)
  assert.equal(allowedPlugin(plugin('libav', 'gst-libav')), false)
  assert.equal(allowedPlugin(plugin('gtk4', 'gst-plugin-gtk4')), false)
  // pipewire, libcamera: another project's plugin
  assert.equal(allowedPlugin(plugin('pipewire', 'pipewire')), false)
})

const files = {
  'libgstapp.so': plugin('gst-plugins-base'),
  'libgstcoreelements.so': plugin('gstreamer'),
  'libgstmatroska.so': plugin('gst-plugins-good'),
  'libgstopus.so': plugin('gst-plugins-base'),
  'libgstvpx.so': plugin('gst-plugins-good'),
  'libgstopenh264.so': plugin('gst-plugins-bad'),
  'libgstx264.so': plugin('gst-plugins-ugly'),
  'libgstlibav.so': plugin('gst-libav'),
  'libgstpipewire.so': plugin('pipewire'),
}
const kept = [
  'libgstapp.so',
  'libgstcoreelements.so',
  'libgstmatroska.so',
  'libgstopus.so',
  'libgstvpx.so',
]
const packageOf = (path) =>
  path.endsWith('coreelements.so')
    ? 'libgstreamer1.0-0'
    : /(matroska|vpx)\.so$/.test(path)
      ? 'gstreamer1.0-plugins-good'
      : 'gstreamer1.0-plugins-base'

/** a system's plugin folder and its packages' copyright files, then the AppDir staged from it */
function withSystem(run) {
  const root = mkdtempSync(join(tmpdir(), 'appimage-gst-'))
  try {
    const system = join(root, 'system')
    const docs = join(root, 'doc')
    const licenses = join(root, 'common-licenses')
    mkdirSync(system)
    for (const [name, bytes] of Object.entries(files)) writeFileSync(join(system, name), bytes)
    writeFileSync(join(system, 'README'), 'not a plugin')
    for (const pkg of [
      'libgstreamer1.0-0',
      'gstreamer1.0-plugins-base',
      'gstreamer1.0-plugins-good',
    ]) {
      mkdirSync(join(docs, pkg), { recursive: true })
      // Debian's copyright files name the licence texts they do not repeat
      writeFileSync(
        join(docs, pkg, 'copyright'),
        `Copyright of ${pkg}\nThe licence is in \`/usr/share/common-licenses/LGPL-2.1'.\n`,
      )
    }
    mkdirSync(licenses)
    writeFileSync(join(licenses, 'LGPL-2.1'), 'GNU LESSER GENERAL PUBLIC LICENSE 2.1')
    // the AppDir as the bundler leaves it: the plugins, and the doc folder tauri.conf maps
    const appDirOf = (staged) => {
      const appDir = join(root, 'gladoffice.AppDir')
      const bundled = join(appDir, 'usr', 'lib', 'gstreamer-1.0')
      mkdirSync(bundled, { recursive: true })
      for (const name of readdirSync(staged).filter((name) => name.endsWith('.so')))
        cpSync(join(staged, name), join(bundled, name))
      cpSync(join(staged, 'doc'), join(appDir, 'usr', 'share', 'doc', 'gladoffice', 'gstreamer'), {
        recursive: true,
      })
      return appDir
    }
    const options = { owner: packageOf, docs, licenses }
    run({ root, system, docs, licenses, options, appDirOf })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test("the AppImage stages and keeps only GStreamer's own, base and good plugins", () => {
  withSystem(({ root, system, options, appDirOf }) => {
    const staged = join(root, 'staged')
    assert.deepEqual(stage(system, staged, options), kept)
    assert.deepEqual(
      readdirSync(staged)
        .filter((name) => name.endsWith('.so'))
        .sort(),
      kept,
    )

    const appDir = appDirOf(staged)
    const bundled = join(appDir, 'usr', 'lib', 'gstreamer-1.0')
    assert.deepEqual(verify(appDir), kept)
    // without VP9 the AppImage could not write WebM
    rmSync(join(bundled, 'libgstvpx.so'))
    assert.throws(() => verify(appDir), /missing for WebM: libgstvpx\.so/)
    writeFileSync(join(bundled, 'libgstvpx.so'), files['libgstvpx.so'])
    writeFileSync(join(bundled, 'libgstopenh264.so'), files['libgstopenh264.so'])
    writeFileSync(join(bundled, 'libgstlibav.so'), files['libgstlibav.so'])
    assert.throws(
      () => verify(appDir),
      /libgstlibav\.so \(gst-libav\); libgstopenh264\.so \(gst-plugins-bad\)/,
    )
    // a build machine without VP9 stops at the staging already
    rmSync(join(system, 'libgstvpx.so'))
    assert.throws(() => stage(system, join(root, 'again'), options), /WebM.*libgstvpx\.so/)
    for (const name of kept) rmSync(join(bundled, name))
    rmSync(join(bundled, 'libgstopenh264.so'))
    rmSync(join(bundled, 'libgstlibav.so'))
    assert.throws(() => verify(appDir), /no GStreamer plugins/)
  })
})

test("every bundled plugin carries its package's copyright file", () => {
  withSystem(({ root, system, docs, licenses, options, appDirOf }) => {
    const staged = join(root, 'staged')
    stage(system, staged, options)
    assert.match(
      readFileSync(join(staged, 'doc', 'gstreamer1.0-plugins-good', 'copyright'), 'utf8'),
      /^Copyright of gstreamer1\.0-plugins-good/,
    )
    // the licence texts they name travel too
    assert.equal(
      readFileSync(join(staged, 'doc', 'common-licenses', 'LGPL-2.1'), 'utf8'),
      'GNU LESSER GENERAL PUBLIC LICENSE 2.1',
    )
    assert.match(
      readFileSync(join(staged, 'doc', 'plugins.txt'), 'utf8'),
      /^libgstvpx\.so gstreamer1\.0-plugins-good$/m,
    )
    const appDir = appDirOf(staged)
    const doc = join(appDir, 'usr', 'share', 'doc', 'gladoffice', 'gstreamer')
    assert.deepEqual(verify(appDir), kept)
    rmSync(join(doc, 'common-licenses', 'LGPL-2.1'))
    assert.throws(() => verify(appDir), /licence texts missing: LGPL-2\.1/)
    writeFileSync(join(doc, 'common-licenses', 'LGPL-2.1'), 'GNU LESSER GENERAL PUBLIC LICENSE 2.1')
    rmSync(join(doc, 'libgstreamer1.0-0', 'copyright'))
    assert.throws(
      () => verify(appDir),
      /no copyright file: libgstcoreelements\.so \(libgstreamer1\.0-0\)/,
    )
    // a plugin the list does not name
    writeFileSync(join(doc, 'plugins.txt'), 'libgstapp.so gstreamer1.0-plugins-base\n')
    assert.throws(() => verify(appDir), /no package named for: libgstcoreelements\.so/)
    // a licence text or a copyright file the system lacks stops the staging
    rmSync(join(licenses, 'LGPL-2.1'))
    assert.throws(() => stage(system, join(root, 'again'), options), /LGPL-2\.1/)
    writeFileSync(join(licenses, 'LGPL-2.1'), 'GNU LESSER GENERAL PUBLIC LICENSE 2.1')
    rmSync(join(docs, 'gstreamer1.0-plugins-good', 'copyright'))
    assert.throws(
      () => stage(system, join(root, 'again'), options),
      /gstreamer1\.0-plugins-good.*copyright/,
    )
  })
})
