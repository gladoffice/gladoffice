// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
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

test("the AppImage stages and keeps only GStreamer's own, base and good plugins", () => {
  const root = mkdtempSync(join(tmpdir(), 'appimage-gst-'))
  try {
    const system = join(root, 'system')
    mkdirSync(system)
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
    for (const [name, bytes] of Object.entries(files)) writeFileSync(join(system, name), bytes)
    writeFileSync(join(system, 'README'), 'not a plugin')
    const staged = join(root, 'staged')
    assert.deepEqual(stage(system, staged), kept)
    assert.deepEqual(readdirSync(staged).sort(), kept)

    const appDir = join(root, 'gladoffice.AppDir')
    const bundled = join(appDir, 'usr', 'lib', 'gstreamer-1.0')
    mkdirSync(bundled, { recursive: true })
    assert.throws(() => verify(appDir), /no GStreamer plugins/)
    // without VP9 the AppImage could not write WebM
    for (const name of kept.filter((name) => name !== 'libgstvpx.so'))
      writeFileSync(join(bundled, name), files[name])
    assert.throws(() => verify(appDir), /missing for WebM: libgstvpx\.so/)
    writeFileSync(join(bundled, 'libgstvpx.so'), files['libgstvpx.so'])
    assert.deepEqual(verify(appDir), kept)
    writeFileSync(join(bundled, 'libgstopenh264.so'), files['libgstopenh264.so'])
    writeFileSync(join(bundled, 'libgstlibav.so'), files['libgstlibav.so'])
    assert.throws(
      () => verify(appDir),
      /libgstlibav\.so \(gst-libav\); libgstopenh264\.so \(gst-plugins-bad\)/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
