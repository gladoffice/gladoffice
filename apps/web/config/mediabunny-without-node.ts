// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

/**
 * Mediabunny (the video export's muxer) reads files from paths only in Node, through its
 * own `node.js` (node:fs). The browser build gets an empty module in its place instead of
 * Vite's browser-external stub, which the browser boundary (web-boundary.ts) forbids.
 */
export function mediabunnyWithoutNode(): Plugin {
  const empty = '\0mediabunny-node'
  return {
    name: 'gladoffice-mediabunny-without-node',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === './node.js' && importer && /[\\/]mediabunny[\\/]dist[\\/]/.test(importer))
        return empty
      return null
    },
    load(id) {
      return id === empty ? 'export {}' : null
    },
  }
}
