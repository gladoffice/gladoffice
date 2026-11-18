// SPDX-License-Identifier: Apache-2.0
// The office area's headless exports (exports/types.ts): loaded on first use.
import { CliError, EXIT } from '../result'
import type { ExportCall, Produced } from './types'

export async function produce(call: ExportCall): Promise<Produced> {
  throw new CliError(EXIT.usage, `cannot export .${call.from} to .${call.to}`, undefined, {
    reason: 'unsupported',
  })
}
