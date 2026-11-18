// SPDX-License-Identifier: Apache-2.0
/**
 * The two G2Ps bound to their data (docs/spec/tts.md, 2-4), read once per worker or process
 * through `read` (a file of the speech files' folder by name). The one place where the
 * Chinese and English G2P modules are joined to the runtime.
 */
import type { G2P } from '.'

export async function loadG2P(read: (name: string) => Promise<Uint8Array>): Promise<G2P> {
  void read
  // filled in when src/g2p/zh/ and src/g2p/en/ land (their data loaders and file names)
  throw new Error('The Chinese and English G2P are not built yet')
}
