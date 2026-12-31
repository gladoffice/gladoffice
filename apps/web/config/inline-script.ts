// SPDX-License-Identifier: Apache-2.0
import { transformSync } from 'esbuild'

/** A script that thousands of pages carry inline, as small as it goes (help-site.md, Page weight). */
export const minifyScript = (code: string): string =>
  transformSync(code, { minify: true, target: 'es2022' }).code.trim()

/** The code of a chrome's `<script>`: the pages inline it themselves, allowed by its hash. */
export const scriptCode = (html: string): string =>
  minifyScript(html.replace(/^<script>\n?|\n?<\/script>$/g, ''))
