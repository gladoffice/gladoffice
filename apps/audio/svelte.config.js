// SPDX-License-Identifier: Apache-2.0
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'
import { warningFilter } from '../../tools/svelte-warnings.mjs'

/** Svelte 5 runes mode everywhere (no legacy component syntax). */
export default { preprocess: vitePreprocess(), compilerOptions: { runes: true, warningFilter } }
