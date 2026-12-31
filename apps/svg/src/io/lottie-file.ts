// SPDX-License-Identifier: Apache-2.0
// A Lottie file's bytes as a drawing (docs/spec/svg-editor.md, Lottie import, dotLottie): the
// reading File › Import Lottie and svg_apply's importLottie share, loaded on first use with the
// importer. The dotLottie reader and the clipper load only for a file that needs them. A
// DragonBones skeleton is read here too, so the menu, the app's AI, the CLI and MCP all take one
// (svg-bones.md, DragonBones import).
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import { NestedTooDeepError, nestsTooDeep } from '../model/levels'
import { importLottie } from './lottie-import'

/** A ZIP begins with "PK": a dotLottie file rather than Lottie JSON. */
const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b

const parsed = (bytes: Uint8Array) =>
  JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>

/** A DragonBones skeleton, alone or in a `.zip` with its pictures; null for any other file. */
async function importSkeleton(bytes: Uint8Array) {
  const files = isZip(bytes) ? unzipCapped(bytes) : {}
  // a dotLottie file has its manifest at the top
  if (files['manifest.json']) return null
  const { importDragonBones, isDragonBones, jsonOf } = await import('./dragonbones-import')
  const sources = isZip(bytes)
    ? Object.keys(files)
        .filter((name) => name.endsWith('.json'))
        .map((name) => files[name]!)
    : [bytes]
  const json = sources.map(jsonOf).find(isDragonBones)
  return json ? importDragonBones(json, files) : null
}

/**
 * Lottie JSON, a dotLottie file (its first animation) or a DragonBones skeleton imported; throws
 * on none of these. `json` is the Lottie, for its preview.
 */
export async function importLottieBytes(bytes: Uint8Array) {
  const skeleton = await importSkeleton(bytes)
  if (skeleton) return { json: null, ...skeleton }
  const json = isZip(bytes)
    ? (await import('../dotlottie')).dotLottieAnimation(bytes)
    : parsed(bytes)
  const clipper = /"ty"\s*:\s*"mm"/.test(JSON.stringify(json))
    ? await (await import('../agent/boolean')).loadClipper()
    : undefined
  const imported = importLottie(json, { clipper })
  if (nestsTooDeep(imported.project)) throw new NestedTooDeepError()
  return { json, ...imported }
}
