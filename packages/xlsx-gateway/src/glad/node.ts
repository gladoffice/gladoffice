// SPDX-License-Identifier: Apache-2.0
// The Node functions the gateway's file helpers use. A browser build gets node-browser.ts in its
// place (package.json, imports), so upstream's file keeps its functions.
export { createHash, randomUUID } from 'node:crypto'
export { closeSync, fsyncSync, openSync, readFileSync, writeFileSync } from 'node:fs'
export { rename, rm } from 'node:fs/promises'
export { basename, dirname, join } from 'node:path'
