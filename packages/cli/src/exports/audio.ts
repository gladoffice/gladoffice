// SPDX-License-Identifier: Apache-2.0
// The audio area's headless exports (exports/types.ts): loaded on first use. Each route is
// `audio render` itself (docs/spec/conversions.md, Export front door).
import { run } from '../commands/audio-run'
import { renderAs, refuseForeign } from './dispatch'
import type { ExportCall, Produced } from './types'

export async function produce(call: ExportCall): Promise<Produced> {
  refuseForeign(call, ['start', 'end', 'no-accompaniment'], 'music')
  return renderAs(run, call)
}
