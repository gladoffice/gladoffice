// SPDX-License-Identifier: Apache-2.0
/**
 * The Batch convert page's formats map data (docs/spec/conversions.md, 10.8): the conversions
 * it draws, from the shared conversion table, as the page's converter does them. Formats are
 * merged by their other spellings (`canonical`); `ext` is the extension a target is written
 * as, which the converter's menus name. Loaded with the map, never with the page.
 */
import { conversions, openWith, targetsFor } from '@gladoffice/platform/conversions'
import { canonical } from '@gladoffice/platform/format-categories'
import { choiceFor, extensionOf, type Choice, type Listed } from './convert-plan'

interface MapPair {
  from: string
  to: string
  /** the target's written extension (`tif` for `tiff`) */
  ext: string
}

function collect(sources: Iterable<[string, readonly Choice[]]>): MapPair[] {
  const pairs = new Map<string, MapPair>()
  for (const [source, choices] of sources) {
    const from = canonical(source)
    for (const { target } of choices) {
      // a bundle (HyperFrames, Remotion) is a zip file, not a format of its own
      const to = canonical(target.file ?? target.ext)
      // a target only an editor's own dialog writes is not the converter's
      if (target.via === 'ui' || to === from || pairs.has(`${from}>${to}`)) continue
      pairs.set(`${from}>${to}`, { from, to, ext: target.ext })
    }
  }
  return [...pairs.values()]
}

/** every conversion the converter does: each opened format to each of its real targets */
export function tablePairs(): MapPair[] {
  const opened = new Set([
    ...conversions.flatMap((entry) => entry.opens),
    ...openWith.flatMap((choice) => choice.extensions),
  ])
  return collect([...opened].map((ext) => [ext, targetsFor(`f.${ext}`)]))
}

/** the listed files' conversions: each file's format to the targets that file reaches */
export function listedPairs(files: readonly Listed[]): MapPair[] {
  return collect(
    files.map((listed) => [
      extensionOf(listed.file.name),
      listed.choices.filter((choice) => choiceFor(listed, choice.target.ext) === choice),
    ]),
  )
}
