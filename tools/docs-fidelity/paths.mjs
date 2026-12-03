// SPDX-License-Identifier: Apache-2.0
import { join, resolve } from 'node:path'
import { mainCheckoutParent, OFFICE_CORPUS } from '../corpus/corpus.mjs'

/**
 * `../tmp` next to the main checkout (AGENTS.md: job files go there), also from a worktree,
 * whose own `../tmp` is another folder; FIDELITY_TMP (or DOCS_FIDELITY_TMP) overrides it.
 */
const override = process.env.FIDELITY_TMP || process.env.DOCS_FIDELITY_TMP
const checkoutParent = mainCheckoutParent()
export const TMP = override ? resolve(override) : join(checkoutParent, 'tmp')
export const DEFAULT_MANIFEST = join(
  override ? join(TMP, 'office-corpus') : join(checkoutParent, OFFICE_CORPUS),
  'MANIFEST.tsv',
)

/** A run folder: a bare name is a folder of its own under `<tmp>/<tool>`, anything with a slash is a path. */
export const runFolder = (value, tool = 'docs-fidelity') =>
  /[\\/]/.test(value) ? resolve(value) : join(TMP, tool, value)
