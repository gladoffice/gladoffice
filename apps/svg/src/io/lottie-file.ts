// SPDX-License-Identifier: Apache-2.0
// A Lottie file's bytes as a drawing (docs/spec/svg-editor.md, Lottie import, dotLottie): the
// reading File › Import Lottie and svg_apply's importLottie share, loaded on first use with the
// importer. The dotLottie reader and the clipper load only for a file that needs them.
import { NestedTooDeepError, nestsTooDeep } from '../model/levels'
import { importLottie } from './lottie-import'

/** A ZIP begins with "PK": a dotLottie file rather than Lottie JSON. */
const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b

/** Lottie JSON or a dotLottie file (its first animation) imported; throws on neither. */
export async function importLottieBytes(bytes: Uint8Array) {
  const json = isZip(bytes)
    ? (await import('../dotlottie')).dotLottieAnimation(bytes)
    : (JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>)
  const clipper = /"ty"\s*:\s*"mm"/.test(JSON.stringify(json))
    ? await (await import('../agent/boolean')).loadClipper()
    : undefined
  const imported = importLottie(json, { clipper })
  if (nestsTooDeep(imported.project)) throw new NestedTooDeepError()
  return { json, ...imported }
}
