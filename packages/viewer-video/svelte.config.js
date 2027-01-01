// SPDX-License-Identifier: Apache-2.0
import { warningFilter } from '../../tools/svelte-warnings.mjs'

/** Svelte 5 runes mode everywhere (no legacy component syntax). */
export default { compilerOptions: { runes: true, warningFilter } }
