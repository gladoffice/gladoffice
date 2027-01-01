// SPDX-License-Identifier: Apache-2.0
import { vitePreprocess } from '@astrojs/svelte'
import { warningFilter } from '../../tools/svelte-warnings.mjs'

export default { preprocess: vitePreprocess(), compilerOptions: { runes: true, warningFilter } }
