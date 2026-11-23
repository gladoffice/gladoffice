// SPDX-License-Identifier: Apache-2.0
/**
 * The libraries' browse order counts (docs/spec/libraries.md, 8): how many templates use each
 * SVG asset and each sound, written by the template build (`packages/templates/scripts/build-index.mjs`) beside the
 * code that reads them. The pictures' counts go into the picture index (`writeLibraryIndex`).
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assetUses } from './svg-assets/usage.mjs'

/** a sound id as the templates name one: no data URL, no file */
const SOUND_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Adds the sounds `value` names (anywhere inside it) to `out`. */
function collectSounds(value, out) {
  if (Array.isArray(value)) {
    for (const item of value) collectSounds(item, out)
    return out
  }
  if (!value || typeof value !== 'object') return out
  for (const key of ['sound', 'transitionSound'])
    if (typeof value[key] === 'string' && SOUND_ID.test(value[key])) out.add(value[key])
  // an audio clip: a lane and its source
  if (typeof value.track === 'string' && typeof value.src === 'string' && SOUND_ID.test(value.src))
    out.add(value.src)
  for (const child of Object.values(value))
    if (child && typeof child === 'object') collectSounds(child, out)
  return out
}

/**
 * How many of `templates` use each sound: an effect's `sound`, a page's `transitionSound` or
 * an audio clip's `src`, each template once.
 * @param {Iterable<object>} templates
 * @returns {Map<string, number>}
 */
export function soundUses(templates) {
  const uses = new Map()
  for (const template of templates)
    for (const id of collectSounds(template, new Set())) uses.set(id, (uses.get(id) ?? 0) + 1)
  return uses
}

/** A usage file's text: `{ "version": 1, "uses": { "<id>": n } }`, ids in code-point order. */
export function usageText(uses) {
  const ids = [...uses.keys()]
    .filter((id) => uses.get(id) > 0)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const lines = ids.map(
    (id, i) => `    ${JSON.stringify(id)}: ${uses.get(id)}${i < ids.length - 1 ? ',' : ''}`,
  )
  return `{\n  "version": 1,\n  "uses": {${lines.length ? `\n${lines.join('\n')}\n  ` : ''}}\n}\n`
}

/** The usage files below the repository root. */
export const usagePaths = (repo) => ({
  svg: join(repo, 'apps', 'svg', 'library-usage.json'),
  sounds: join(repo, 'packages', 'music-core', 'src', 'sfx', 'usage.json'),
})

/**
 * Writes both usage files from `templates`. Returns how many SVG assets and sounds a
 * template uses.
 * @param {object[]} templates
 * @param {string} repo the repository root
 */
export function writeLibraryUsage(templates, repo) {
  const paths = usagePaths(repo)
  const svg = assetUses(templates)
  const sounds = soundUses(templates)
  writeFileSync(paths.svg, usageText(svg))
  writeFileSync(paths.sounds, usageText(sounds))
  return { svg: svg.size, sounds: sounds.size }
}
