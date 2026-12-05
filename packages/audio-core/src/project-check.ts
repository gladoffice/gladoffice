// SPDX-License-Identifier: Apache-2.0
/**
 * `gladoffice audio check` on a project (docs/format/gladaudio.md, Validation): the strict
 * reader, then what opens with a warning: a source no clip plays, a media file the project
 * does not list, a decoded length other than the project's, and a mix that clips.
 */
import { mix } from './mix'
import {
  decodeProject,
  readProject,
  type ProjectEntries,
  type ProjectWarning,
  type SourceDecoder,
} from './project'

export async function checkProject(
  input: Uint8Array | ProjectEntries,
  decode?: SourceDecoder,
): Promise<{ warnings: ProjectWarning[]; newer: boolean }> {
  const pkg = await readProject(input)
  const { doc, warnings } = await decodeProject(pkg, decode ? { decode } : {})
  let peak = 0
  for (const channel of mix(doc)) for (const v of channel) peak = Math.max(peak, Math.abs(v))
  if (peak > 1)
    warnings.push({
      code: 'clipping',
      message: `the mix peaks at ${(20 * Math.log10(peak)).toFixed(1)} dBFS and clips when it is written`,
    })
  return { warnings, newer: pkg.newer }
}
