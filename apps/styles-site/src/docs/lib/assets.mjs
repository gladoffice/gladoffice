// SPDX-License-Identifier: Apache-2.0
/**
 * The developer docs' own files (docs/spec/docs-site.md, Build and hosting): Astro's hashed
 * assets and the main site's page script under `/docs/_assets/`, the samples under
 * `/docs/samples/`. Pure; used by the layout (through lib/site.ts) and scripts/build-docs.mjs.
 */
import { createHash } from 'node:crypto'

/** the docs' hashed files (astro.docs.config.mjs `build.assets`), cached as immutable */
export const DOCS_ASSETS = '/docs/_assets/'

/** the main site's page script's address: content-hashed, so the folder stays immutable */
export const docsScriptPath = (script) =>
  `${DOCS_ASSETS}site.${createHash('sha256').update(script).digest('hex').slice(0, 10)}.js`
