// SPDX-License-Identifier: Apache-2.0
// Where a packaged app keeps its own files (docs/spec/desktop-electron.md, Building the
// packages, Layout): one list for the main process that loads them and scripts/package.mjs
// that puts them there. A packaged app whose addon path disagreed with its package opened
// no window (2026-12-11).

/** electron/build.mjs's bundles in out/: the main process, the two preloads, the compute process and the offline list's worker */
export const BUNDLES = [
  'main.cjs',
  'preload.cjs',
  'quickbar-preload.cjs',
  'compute.cjs',
  'offline-worker.cjs',
]

export const ADDON = 'gladoffice-desktop-node.node'

/** the addon inside the app, which electron-builder unpacks beside the asar (`asarUnpack`) */
export const ADDON_IN_APP = `native/${ADDON}`

/** the addon from the resources folder (`process.resourcesPath`) of a packaged app */
export const PACKED_ADDON = ['app.asar.unpacked', 'native', ADDON]

export const engineName = (platform: string) =>
  platform === 'win32' ? 'gladoffice-engine.exe' : 'gladoffice-engine'
