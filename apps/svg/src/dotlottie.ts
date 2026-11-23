// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/svg/dotlottie`: the `.lottie` container (docs/spec/svg-editor.md, dotLottie).
 * The public dotLottie format, version 1 layout: `manifest.json`, `animations/<id>.json`
 * and `images/<file>` in a ZIP. Loaded with `import()` on use; no Svelte, store or
 * artboard module. Only `artworkToDotLottie` parses (with the page's DOMParser).
 */
import { strFromU8, strToU8, zipSync, type Zippable } from 'fflate'
import { toBase64 } from '@gladoffice/platform/base64'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import { artworkProject } from './artwork'
import { exportLottie } from './io/lottie-export'

export interface DotLottieAnimation {
  /** The file name under `animations/`, without `.json`. */
  id: string
  json: object
  /** Whether a player repeats it (the manifest's `loop`); left out when not given. */
  loop?: boolean
}

export interface DotLottieAsset {
  /** The file name under `images/`. */
  path: string
  bytes: Uint8Array
}

const SAFE_NAME = /^[\w-][\w.-]*$/

/** An animation id from a name: its letters, digits, `-` and `_`, else `animation`. */
export function dotLottieId(name: string): string {
  const id = name
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
  return id || 'animation'
}

/** A dotLottie (version 1) file of the animations, the first one played by default. */
export function toDotLottie(
  animations: DotLottieAnimation[],
  assets: DotLottieAsset[] = [],
): Uint8Array {
  if (animations.length === 0) throw new Error('A dotLottie file needs an animation.')
  const files: Zippable = {}
  for (const { id, json } of animations) {
    if (!SAFE_NAME.test(id) || files[`animations/${id}.json`])
      throw new Error(`Bad dotLottie animation id: ${id}`)
    files[`animations/${id}.json`] = strToU8(JSON.stringify(json))
  }
  for (const { path, bytes } of assets) {
    if (!SAFE_NAME.test(path)) throw new Error(`Bad dotLottie image name: ${path}`)
    // pictures are compressed already
    files[`images/${path}`] = [bytes, { level: 0 }]
  }
  const manifest = {
    version: '1',
    generator: 'GladOffice',
    animations: animations.map(({ id, loop }) => (loop === undefined ? { id } : { id, loop })),
  }
  return zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), ...files })
}

/** An SVG editor file's animation as a dotLottie file; null without the editor's metadata. */
export function artworkToDotLottie(svgText: string): Uint8Array | null {
  const project = artworkProject(svgText)
  if (!project) return null
  return toDotLottie([
    {
      id: dotLottieId(project.name),
      json: exportLottie(project).lottie,
      loop: project.loop !== false,
    },
  ])
}

/**
 * The first animation of a dotLottie file (version 1 or 2): the manifest's first, else the
 * first JSON under `animations/` or `a/`. Throws on a file that is not one.
 */
export function dotLottieAnimation(bytes: Uint8Array): Record<string, unknown> {
  // what the entries may declare (fflate allocates it): far past any real animation
  const files = unzipCapped(bytes, {
    entry: 64 * 1024 * 1024,
    total: 256 * 1024 * 1024,
    count: 1000,
  })
  const folders = ['animations/', 'a/']
  let id: unknown
  try {
    const manifest = JSON.parse(strFromU8(files['manifest.json'] ?? new Uint8Array())) as {
      animations?: { id?: unknown }[]
    }
    id = manifest.animations?.[0]?.id
  } catch {
    id = undefined
  }
  const named =
    typeof id === 'string' ? folders.map((folder) => `${folder}${id}.json`) : ([] as string[])
  const path =
    named.find((name) => files[name]) ??
    Object.keys(files)
      .filter((name) => folders.some((folder) => name.startsWith(folder)) && name.endsWith('.json'))
      .sort()[0]
  if (!path) throw new Error('No animation in the dotLottie file.')
  return withImages(JSON.parse(strFromU8(files[path]!)) as Record<string, unknown>, files)
}

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}

/**
 * The animation with each picture asset whose file is in the container (`images/`, or `i/`
 * in version 2) read into a data URL, as a Lottie file with embedded pictures has it.
 */
function withImages(
  animation: Record<string, unknown>,
  files: Record<string, Uint8Array>,
): Record<string, unknown> {
  if (!Array.isArray(animation.assets)) return animation
  const assets = animation.assets.map((asset: unknown) => {
    if (typeof asset !== 'object' || asset === null) return asset
    const { p: name } = asset as { p?: unknown }
    if (typeof name !== 'string' || name.startsWith('data:')) return asset
    const type = IMAGE_TYPES[name.split('.').pop()!.toLowerCase()]
    const bytes = files[`images/${name}`] ?? files[`i/${name}`]
    if (!type || !bytes) return asset
    return { ...asset, u: '', p: `data:${type};base64,${toBase64(bytes)}`, e: 1 }
  })
  return { ...animation, assets }
}
