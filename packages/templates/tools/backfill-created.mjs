#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Fills `created` where a template has none (docs/spec/template-semantics.md, Creation
 * time): the author time of the first commit that added the file, following renames, or
 * now for a file not committed yet. Never changes an existing value; a second run changes
 * nothing. An in-flight template branch runs it before it is merged into next.
 *
 *   bun run --filter @gladoffice/templates created
 */
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { backfillCreated } from './lib/created.mjs'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'templates')
const started = Date.now()
const { git, now } = backfillCreated(dir)
console.log(
  `✓ created: ${git.length} template(s) dated by git, ${now.length} not committed yet dated now (${((Date.now() - started) / 1000).toFixed(1)} s)`,
)
