// SPDX-License-Identifier: Apache-2.0
// The music area's headless exports (exports/types.ts): loaded on first use. Each route is
// `music render` itself (docs/spec/conversions.md, Export front door).
import { run } from '../commands/music-run'
import { renderAs, refuseForeign } from './dispatch'
import type { ExportCall, Produced } from './types'

export async function produce(call: ExportCall): Promise<Produced> {
  refuseForeign(call, ['bitrate'], 'sound file')
  return renderAs(run, call)
}
