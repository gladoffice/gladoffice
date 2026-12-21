// SPDX-License-Identifier: Apache-2.0
/**
 * The CLI's native compute (docs/spec/native-compute.md, The command line): the platform
 * package's addon, loaded on the first routed call and handed to `nativeCaps` and
 * `invokeNative`, so the shared callers (AVIF, Trace image, MP3) take it as the desktop app's.
 * Anything wrong with the addon leaves the WASM paths, silently.
 */
import { createRequire } from 'node:module'
import { setNativeHost, type NativeCaps } from '@gladoffice/platform/native-compute'

interface Addon {
  version(): string
  caps(): NativeCaps
  [command: string]: unknown
}

type Command = (meta: unknown, bytes: Uint8Array) => Promise<Uint8Array>

/** the platform package's addon, as `require` from the CLI's own folder finds it */
export const platformAddon = (platform = process.platform, arch = process.arch): string =>
  `@gladoffice/cli-${platform}-${arch}/gladoffice.node`

/** `path` opened as a Node addon whatever its name: cargo writes `lib….so`, `….dylib`, `….dll` */
function dlopen(path: string): unknown {
  const module = { exports: {} }
  process.dlopen(module, path)
  return module.exports
}

/** The addon, or null when off, missing, unloadable, another version or another probe shape. */
export function loadNativeAddon(
  version: string,
  env: NodeJS.ProcessEnv = process.env,
  open: (path: string) => unknown = dlopen,
  resolve: (name: string) => string = createRequire(import.meta.url).resolve,
): Addon | null {
  if (env.GLADOFFICE_WASM_ONLY === '1') return null
  try {
    const addon = open(env.GLADOFFICE_NATIVE_ADDON || resolve(platformAddon())) as Addon
    if (addon.version() !== version.replace(/-dev$/, '')) return null
    return addon.caps().version === 1 ? addon : null
  } catch {
    return null
  }
}

/** Installs the loader as native compute's host; the addon is opened on the first probe. */
export function installNativeHost(version: string, load = () => loadNativeAddon(version)): void {
  let addon: Addon | null | undefined
  const opened = () => (addon === undefined ? (addon = load()) : addon)
  setNativeHost({
    caps: async () => opened()?.caps() ?? null,
    async invoke(command, bytes, meta) {
      const run = opened()?.[command]
      if (!command.startsWith('native_') || typeof run !== 'function')
        throw new Error(`The CLI's addon has no ${command}.`)
      return (run as Command).call(addon, meta, bytes)
    },
  })
}
