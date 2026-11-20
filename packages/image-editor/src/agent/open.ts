// SPDX-License-Identifier: Apache-2.0
import type { PictureAgentHost } from './surface'

/**
 * Loads the Picture tab's agent surface (docs/spec/image-editor.md, AI). The first open
 * imports only this module on use (src/agent/lazy.ts): the surface's long list of files to
 * preload (every op, filter and retouch part) is written in this chunk, not in the editor's.
 */
export const openPictureAgentSurface = (host: PictureAgentHost) =>
  import('./surface').then((m) => m.createPictureAgentSurface(host))
