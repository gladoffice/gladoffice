// SPDX-License-Identifier: Apache-2.0
import { vitePreprocess } from '@astrojs/svelte'

export default { preprocess: vitePreprocess(), compilerOptions: { runes: true } }
